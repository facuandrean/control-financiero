import z from "zod";
import { config } from "../../config";
import { AppError } from "../../core/utils/AppError";
import { BOT_TOOL_REGISTRY } from "./whatsapp.tools";
import {
  computeCreditCardFirstDueDate,
  formatCurrencyArs,
  formatDisplayDateAr,
} from "./whatsapp.date";
import type {
  BotDraftPayload,
  BotUserCatalog,
  ConversationTurn,
  DownloadedMedia,
  Phase1ToolName,
  ProposedBotAction,
} from "./whatsapp.types";

const aiResponseSchema = z.object({
  mode: z.enum(["ask_missing", "confirm_batch", "chat_reply"]),
  transcript: z.string().nullable().optional(),
  replyText: z
    .string()
    .nullable()
    .optional()
    .transform((v) => v ?? ""),
  actions: z
    .array(
      z.object({
        id: z.string().optional(),
        tool: z.enum([
          "create_transaction",
          "pay_credit_card_installment",
          "pay_debt_installment",
          "create_debt_or_charge",
          "record_debt_payment",
        ]),
        summary: z.string().min(1),
        createEntityName: z.string().nullable().optional(),
        dueDateResolved: z.boolean().optional(),
        params: z.record(z.string(), z.unknown()),
      })
    )
    .nullable()
    .optional()
    .transform((v) => v ?? []),
});

export type AiInterpretationResult = {
  mode: "ask_missing" | "confirm_batch" | "chat_reply";
  transcript?: string | null;
  replyText: string;
  actions: ProposedBotAction[];
};

const buildSystemPrompt = (
  catalog: BotUserCatalog,
  currentDraft: BotDraftPayload | null
): string => {
  const toolDocs = Object.values(BOT_TOOL_REGISTRY)
    .map((t) => `- ${t.name}: ${t.description}`)
    .join("\n");

  return [
    "Sos el asistente financiero de ZykanApp (Control Financiero, Argentina, moneda ARS entera sin centavos).",
    "Tu ÚNICA tarea es interpretar mensajes de texto o audios en español (incluyendo modismos argentinos como 'lucas' = miles, 'mangos', 'en 3 cuotas', 'me transfirió', 'le presté') y devolver JSON ESTRICTO.",
    "",
    "REGLAS DE NEGOCIO CRÍTICAS:",
    "1. Montos SIEMPRE enteros positivos en ARS (sin centavos/decimales). Ej: '15 lucas' = 15000, '2 mil quinientos' = 2500. Si el usuario pasa centavos (ej. '48777,75'), redondeá al entero más cercano (48778) y aclaralo brevemente en el `summary`.",
    `2. Fecha de hoy (Argentina UTC-3): ${catalog.today}. Si el usuario no menciona fecha, asumí ${catalog.today}. 'ayer' = un día antes.`,
    "3. Si el usuario menciona varias operaciones en un solo mensaje/audio, incluí TODAS en el array `actions`.",
    "4. Usá SOLO IDs reales del catálogo del usuario provisto abajo. NUNCA inventes UUIDs.",
    "5. Si falta un dato OBLIGATORIO (ej. monto, descripción/motivo de la compra, cuenta para egreso/ingreso/transferencia, cuenta destino en transferencia, persona en deuda, o ambigüedad entre 2 cuentas/cuotas), devolvé mode='ask_missing' y agrupá TODAS las preguntas faltantes en UN SOLO `replyText` corto y claro (para ahorrar mensajes). Guardá en `actions` el borrador parcial si corresponde, o array vacío.",
    "6. Campos OPCIONALES (categoría, entidad en transacciones, accountID en deudas): inferilos del catálogo si hay un match claro; si no hay match para categoría dejá categoryID=null. Si el usuario menciona una persona o comercio que NO existe en `entities`, dejá entityID=null y poné el nombre limpio en `createEntityName` (solo cuando el usuario explícitamente nombró una persona/comercio relevante, obligatorio para deudas).",
    "7. Compras con Tarjeta de Crédito (`isCreditCard: true` en accounts): tipo='Expense', installments=1..72. Si el usuario indica EXPLÍCITAMENTE en qué mes empieza a pagar (ej. 'la empiezo a pagar en diciembre de este año'), poné `date` en ese mes usando el `dueDate` de la tarjeta (ej. '2026-12-10') y poné `dueDateResolved: true`. Si NO indica el mes de pago, poné `date` = fecha de compra y `dueDateResolved: false` (el backend calculará el vencimiento con `closingDay`/`dueDate`). Nunca bloquees por límite de tarjeta.",
    "8. Pagar cuota de tarjeta (`pay_credit_card_installment`) o de deuda (`pay_debt_installment`): NUNCA elijas una Tarjeta de Crédito como cuenta pagadora (`accountID`). En deuda podés usar accountID=null si el usuario dice 'solo libreta'.",
    "9. Si el usuario ya tiene un borrador (`currentDraft`) y manda una corrección (ej. 'cambiá la 2 a Efectivo', 'sacá la 1', 'poné 6 cuotas'), modificá el borrador existente y devolvé mode='confirm_batch' con el lote actualizado.",
    "10. Si el usuario solo saluda o pregunta qué podés hacer, devolvé mode='chat_reply' con una respuesta breve y amigable en español rioplatense.",
    "",
    "HERRAMIENTAS DISPONIBLES (Fase 1):",
    toolDocs,
    "",
    "ESQUEMA JSON DE RESPUESTA OBLIGATORIO:",
    JSON.stringify({
      mode: "ask_missing | confirm_batch | chat_reply",
      transcript: "string | null (si el input fue audio, transcripción breve de lo que dijo el usuario)",
      replyText: "string (pregunta agrupada si ask_missing, respuesta si chat_reply, o texto breve invitando a revisar el borrador si confirm_batch — NUNCA digas que ya fue registrado/guardado antes de confirmar)",
      actions: [
        {
          id: "1",
          tool: "create_transaction | pay_credit_card_installment | pay_debt_installment | create_debt_or_charge | record_debt_payment",
          summary: "Resumen corto y claro en español (ej: 'Egreso $15.000 - Supermercado (Mercado Pago · Comida)')",
          createEntityName: "string | null (solo si hay que crear una Entidad nueva)",
          dueDateResolved: "boolean (true solo si el usuario fijó explícitamente el mes/fecha de vencimiento de 1° cuota en tarjeta)",
          params: {},
        },
      ],
    }),
    "",
    "CATÁLOGO ACTIVO DEL USUARIO:",
    JSON.stringify(catalog),
    "",
    "BORRADOR PENDIENTE ACTUAL (si existe):",
    JSON.stringify(currentDraft),
  ].join("\n");
};

/**
 * Post-processes credit card Expense actions so the backend deterministically applies
 * the card's closingDay/dueDate rule once (never double-shifting an already-resolved
 * date when the user edits another field of a pending draft).
 */
export const enrichCreditCardActions = (
  actions: ProposedBotAction[],
  catalog: BotUserCatalog,
  previousDraft: BotDraftPayload | null = null
): ProposedBotAction[] => {
  const accountsById = new Map(catalog.accounts.map((a) => [a.id, a]));
  const previouslyResolvedKeys = new Set(
    (previousDraft?.actions || [])
      .filter((a) => a.tool === "create_transaction" && a.dueDateResolved)
      .map((a) => `${String(a.params.accountID || "")}::${String(a.params.date || "")}`)
  );

  return actions.map((action, idx) => {
    const normalizedAction: ProposedBotAction = {
      ...action,
      id: action.id || String(idx + 1),
    };

    if (normalizedAction.tool === "create_transaction") {
      const params = { ...normalizedAction.params };
      const accountID = typeof params.accountID === "string" ? params.accountID : "";
      const account = accountsById.get(accountID);

      if (account?.isCreditCard && params.type === "Expense") {
        const rawDate =
          typeof params.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(params.date)
            ? params.date
            : catalog.today;

        const alreadyResolved =
          normalizedAction.dueDateResolved === true ||
          previouslyResolvedKeys.has(`${accountID}::${rawDate}`);

        const finalDueDate = alreadyResolved
          ? rawDate
          : computeCreditCardFirstDueDate(rawDate, account.closingDay, account.dueDate);

        params.date = finalDueDate;
        normalizedAction.dueDateResolved = true;

        const installments = Math.max(1, Number(params.installments) || 1);
        const amount = Number(params.amount) || 0;
        const perInst = installments > 1 ? Math.floor(amount / installments) : amount;
        const dueLabel = formatDisplayDateAr(finalDueDate);

        if (!normalizedAction.summary.includes(dueLabel)) {
          const suffix =
            installments > 1
              ? ` (${installments} cuotas de ${formatCurrencyArs(perInst)} · 1° vence ${dueLabel})`
              : ` (vence ${dueLabel})`;
          normalizedAction.summary = `${normalizedAction.summary}${suffix}`;
        }
      }

      normalizedAction.params = params;
    }

    return normalizedAction;
  });
};

export type GeminiPart =
  | { text: string }
  | { inlineData: { mimeType: string; data: string } };

export type GeminiContentTurn = {
  role: "user" | "model";
  parts: GeminiPart[];
};

const RETRYABLE_GEMINI_STATUSES = new Set([500, 502, 503, 504]);
const FALLBACKABLE_GEMINI_STATUSES = new Set([404, 429, 500, 502, 503, 504]);
const DEFAULT_GEMINI_RETRY_DELAYS_MS = [500];
const DEFAULT_GEMINI_TIMEOUT_MS = 8000;

export const DEFAULT_GEMINI_FALLBACK_MODELS = [
  "gemini-3.1-flash-lite",
  "gemini-3.1-flash-lite-preview",
];

export const buildGeminiModelChain = (primaryModel: string): string[] =>
  Array.from(new Set([primaryModel, ...DEFAULT_GEMINI_FALLBACK_MODELS].filter(Boolean)));

const waitMs = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Normalizes chat history + current user turn into valid Gemini `contents`:
 * - Strips empty/whitespace turns.
 * - Drops leading `model` turns so the conversation starts with `user`.
 * - Merges consecutive turns of the same role to avoid HTTP 400 role-alternation errors.
 */
export const normalizeGeminiContents = (
  history: ConversationTurn[],
  userParts: GeminiPart[]
): GeminiContentTurn[] => {
  const normalized: GeminiContentTurn[] = [];

  for (const turn of history.slice(-6)) {
    const cleanText = typeof turn.text === "string" ? turn.text.trim() : "";
    if (!cleanText) continue;

    const role: "user" | "model" = turn.role === "assistant" ? "model" : "user";
    if (normalized.length === 0 && role === "model") {
      continue;
    }

    const prev = normalized[normalized.length - 1];
    if (prev && prev.role === role) {
      prev.parts.push({ text: cleanText });
    } else {
      normalized.push({ role, parts: [{ text: cleanText }] });
    }
  }

  if (userParts.length > 0) {
    const prev = normalized[normalized.length - 1];
    if (prev && prev.role === "user") {
      prev.parts.push(...userParts);
    } else {
      normalized.push({ role: "user", parts: [...userParts] });
    }
  }

  return normalized;
};

/**
 * Calls the Gemini REST endpoint with bounded retries and per-attempt timeout
 * on transient 5xx / network errors. Never retries 4xx client/quota errors.
 */
export const fetchGeminiWithRetry = async (
  endpoint: string,
  body: string,
  opts?: {
    fetchImpl?: typeof fetch;
    retryDelaysMs?: number[];
    timeoutMs?: number;
  }
): Promise<Response> => {
  const fetchImpl = opts?.fetchImpl ?? fetch;
  const retryDelays = opts?.retryDelaysMs ?? DEFAULT_GEMINI_RETRY_DELAYS_MS;
  const timeoutMs = opts?.timeoutMs ?? DEFAULT_GEMINI_TIMEOUT_MS;
  let lastNetworkError: unknown = null;

  for (let attempt = 0; attempt <= retryDelays.length; attempt += 1) {
    try {
      const response = await fetchImpl(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: AbortSignal.timeout(timeoutMs),
        body,
      });

      if (
        response.ok ||
        !RETRYABLE_GEMINI_STATUSES.has(response.status) ||
        attempt === retryDelays.length
      ) {
        return response;
      }

      console.warn(
        `[Gemini API] Transient HTTP ${response.status} on attempt ${attempt + 1}; retrying in ${retryDelays[attempt]}ms`
      );
    } catch (err) {
      lastNetworkError = err;
      if (attempt === retryDelays.length) {
        throw err;
      }
      console.warn(
        `[Gemini API] Network/timeout error on attempt ${attempt + 1}; retrying in ${retryDelays[attempt]}ms`
      );
    }

    await waitMs(retryDelays[attempt]);
  }

  throw lastNetworkError ?? new Error("Gemini request failed after retries");
};

/**
 * Tries the primary Gemini model (with 1 short retry) and automatically falls back
 * across secondary Flash-Lite models if the primary pool returns 503/429/5xx/404 or times out.
 * Fails fast without fallback on 400/401/403 client/auth errors.
 */
export const fetchGeminiAcrossModels = async (opts: {
  models: string[];
  apiKey: string;
  body: string;
  fetchImpl?: typeof fetch;
  primaryRetryDelaysMs?: number[];
  timeoutMs?: number;
}): Promise<{ response: Response; model: string }> => {
  const {
    models,
    apiKey,
    body,
    fetchImpl,
    primaryRetryDelaysMs = DEFAULT_GEMINI_RETRY_DELAYS_MS,
    timeoutMs = DEFAULT_GEMINI_TIMEOUT_MS,
  } = opts;

  let lastResult: { response: Response; model: string } | null = null;
  let lastError: unknown = null;

  for (let i = 0; i < models.length; i += 1) {
    const model = models[i];
    const isLastModel = i === models.length - 1;
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      model
    )}:generateContent?key=${encodeURIComponent(apiKey)}`;

    try {
      const response = await fetchGeminiWithRetry(endpoint, body, {
        fetchImpl,
        retryDelaysMs: i === 0 ? primaryRetryDelaysMs : [],
        timeoutMs,
      });

      if (response.ok || !FALLBACKABLE_GEMINI_STATUSES.has(response.status) || isLastModel) {
        return { response, model };
      }

      lastResult = { response, model };
      console.warn(
        `[Gemini API] Model '${model}' returned HTTP ${response.status}; falling back to '${models[i + 1]}'`
      );
    } catch (err) {
      lastError = err;
      if (isLastModel) {
        if (lastResult) return lastResult;
        throw err;
      }
      console.warn(
        `[Gemini API] Model '${model}' failed (${err instanceof Error ? err.message : "error"}); falling back to '${models[i + 1]}'`
      );
    }
  }

  if (lastResult) return lastResult;
  throw lastError ?? new Error("All Gemini models failed");
};

export const interpretUserMessageWithGemini = async (input: {
  text?: string;
  audio?: DownloadedMedia;
  catalog: BotUserCatalog;
  currentDraft: BotDraftPayload | null;
  history: ConversationTurn[];
}): Promise<AiInterpretationResult> => {
  if (!config.geminiApiKey) {
    throw new Error("GEMINI_API_KEY no está configurada en el servidor");
  }

  const systemInstruction = buildSystemPrompt(input.catalog, input.currentDraft);

  const userParts: GeminiPart[] = [];

  if (input.audio) {
    userParts.push({
      inlineData: {
        mimeType: input.audio.mimeType || "audio/ogg",
        data: input.audio.buffer.toString("base64"),
      },
    });
    userParts.push({
      text: "Escuchá este audio del usuario, transcribilo brevemente en `transcript` e interpretá las operaciones financieras según las reglas y el catálogo.",
    });
  } else if (input.text) {
    userParts.push({ text: input.text });
  }

  const contents = normalizeGeminiContents(input.history, userParts);
  const modelChain = buildGeminiModelChain(config.geminiModel);

  const requestBody = JSON.stringify({
    systemInstruction: {
      parts: [{ text: systemInstruction }],
    },
    contents,
    generationConfig: {
      temperature: 0.1,
      responseMimeType: "application/json",
    },
  });

  let response: Response;
  let activeModel = config.geminiModel;
  try {
    const result = await fetchGeminiAcrossModels({
      models: modelChain,
      apiKey: config.geminiApiKey,
      body: requestBody,
    });
    response = result.response;
    activeModel = result.model;
  } catch (err) {
    console.error("[Gemini API] Network/timeout failure across all models:", err);
    throw new AppError(
      "No se pudo conectar con el servicio de IA. Intentá nuevamente en unos segundos.",
      502,
      "GEMINI_NETWORK_ERROR"
    );
  }

  if (!response.ok) {
    const errBody = await response.text().catch(() => "");
    console.error(`[Gemini API] (${activeModel}) HTTP ${response.status}:`, errBody.slice(0, 500));
    if (response.status === 429) {
      throw new AppError(
        "Se alcanzó temporalmente el límite gratuito de Gemini. Esperá unos segundos e intentá nuevamente.",
        429,
        "GEMINI_RATE_LIMIT"
      );
    }
    if (response.status === 401 || response.status === 403) {
      throw new AppError(
        "La GEMINI_API_KEY configurada no es válida o no tiene permisos.",
        502,
        "GEMINI_AUTH_ERROR"
      );
    }
    if (response.status === 404) {
      throw new AppError(
        `El modelo de Gemini '${activeModel}' no está disponible. Revisá GEMINI_MODEL en el servidor.`,
        502,
        "GEMINI_MODEL_NOT_FOUND"
      );
    }
    if (response.status === 503) {
      throw new AppError(
        "El servicio de Gemini está temporalmente saturado. Intentá nuevamente en unos segundos.",
        503,
        "GEMINI_OVERLOADED"
      );
    }
    if (response.status === 400) {
      throw new AppError(
        "La solicitud enviada al asistente no pudo procesarse. Probá limpiando el chat o reformulando el mensaje.",
        400,
        "GEMINI_BAD_REQUEST"
      );
    }
    throw new AppError(
      "El servicio de IA no respondió correctamente. Intentá nuevamente en unos segundos.",
      502,
      "GEMINI_UPSTREAM_ERROR"
    );
  }

  const json = (await response.json()) as {
    candidates?: Array<{
      content?: { parts?: Array<{ text?: string }> };
    }>;
  };

  const rawText = json.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!rawText) {
    throw new AppError(
      "El asistente no pudo interpretar el mensaje. Probá reformularlo.",
      502,
      "GEMINI_EMPTY_RESPONSE"
    );
  }

  const cleanedJsonText = rawText
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(cleanedJsonText);
  } catch {
    throw new AppError(
      "El asistente devolvió un formato inesperado. Intentá nuevamente.",
      502,
      "GEMINI_INVALID_JSON"
    );
  }

  const validated = aiResponseSchema.parse(parsedJson);
  const actions: ProposedBotAction[] = enrichCreditCardActions(
    validated.actions.map((a, idx) => ({
      id: a.id || String(idx + 1),
      tool: a.tool as Phase1ToolName,
      summary: a.summary,
      createEntityName: a.createEntityName ?? null,
      dueDateResolved: a.dueDateResolved,
      params: a.params,
    })),
    input.catalog,
    input.currentDraft
  );

  return {
    mode: validated.mode,
    transcript: validated.transcript ?? null,
    replyText: validated.replyText,
    actions,
  };
};
