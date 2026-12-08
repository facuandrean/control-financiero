import z from "zod";
import { NextFunction, Request, Response } from "express";
import { config } from "../../config";
import { AppError } from "../../core/utils/AppError";
import { sendSuccess } from "../../core/utils/responses";
import { interpretUserMessageWithGemini } from "./whatsapp.ai";
import {
  executeActionBatch,
  validateProposedAction,
} from "./whatsapp.tools";
import {
  buildUserCatalog,
  productionExecutors,
} from "./whatsapp.engine";
import type {
  BotDraftPayload,
  ConversationTurn,
  DownloadedMedia,
  Phase1ToolName,
  ProposedBotAction,
} from "./whatsapp.types";

const MAX_AUDIO_DECODED_BYTES = 6 * 1024 * 1024; // 6 MB decoded audio limit

const allowedAudioMimePrefixes = [
  "audio/webm",
  "audio/ogg",
  "audio/mp4",
  "audio/mpeg",
  "audio/mp3",
  "audio/wav",
  "audio/aac",
  "audio/m4a",
  "audio/x-m4a",
];

const proposedActionInputSchema = z.object({
  id: z.string().min(1).max(32),
  tool: z.enum([
    "create_transaction",
    "pay_credit_card_installment",
    "pay_debt_installment",
    "create_debt_or_charge",
    "record_debt_payment",
  ]),
  summary: z.string().min(1).max(400),
  params: z.record(z.string(), z.unknown()),
  createEntityName: z.string().max(120).nullable().optional(),
  dueDateResolved: z.boolean().optional(),
});

export const interpretAssistantRequestSchema = z
  .object({
    text: z.string().max(2000).optional(),
    audioBase64: z.string().max(9_000_000).optional(),
    audioMimeType: z.string().max(100).optional(),
    currentDraft: z
      .object({
        actions: z.array(proposedActionInputSchema).max(20),
        missingFieldsQuestion: z.string().nullable().optional(),
      })
      .nullable()
      .optional(),
    history: z
      .array(
        z.object({
          role: z.enum(["user", "assistant"]),
          text: z.string().max(2000),
        })
      )
      .max(12)
      .optional()
      .default([]),
  })
  .refine(
    (data) => Boolean(data.text?.trim() || data.audioBase64?.trim()),
    { message: "Debés enviar un texto o un audio para interpretar" }
  );

export const confirmAssistantRequestSchema = z.object({
  actions: z
    .array(proposedActionInputSchema)
    .min(1, "No hay operaciones pendientes para confirmar")
    .max(20, "Máximo 20 operaciones por lote"),
});

export const sanitizeAudioInput = (
  audioBase64: string,
  rawMimeType?: string
): DownloadedMedia => {
  // Strip optional data URI prefix (`data:audio/webm;base64,...`)
  const stripped = audioBase64.includes(",")
    ? audioBase64.slice(audioBase64.indexOf(",") + 1)
    : audioBase64;

  const cleanBase64 = stripped.replace(/\s+/g, "");
  const buffer = Buffer.from(cleanBase64, "base64");

  if (buffer.byteLength === 0) {
    throw new AppError("El audio recibido está vacío", 400, "EMPTY_AUDIO");
  }
  if (buffer.byteLength > MAX_AUDIO_DECODED_BYTES) {
    throw new AppError(
      "El audio supera el tamaño máximo permitido (6 MB)",
      400,
      "AUDIO_TOO_LARGE"
    );
  }

  const baseMime = (rawMimeType || "audio/webm").split(";")[0].trim().toLowerCase();
  const isAllowed = allowedAudioMimePrefixes.some((p) => baseMime === p);
  const mimeType = isAllowed ? baseMime : "audio/webm";

  return { buffer, mimeType };
};

export const assistantController = {
  getStatus: async (_req: Request, res: Response) => {
    return sendSuccess(res, {
      configured: Boolean(config.geminiApiKey),
      model: config.geminiModel,
    });
  },

  interpret: async (req: Request, res: Response, next: NextFunction) => {
    try {
      const userID = req.user?.id;
      if (!userID) {
        throw new AppError("Usuario no autenticado", 401, "UNAUTHORIZED");
      }

      if (!config.geminiApiKey) {
        throw new AppError(
          "El asistente IA todavía no está configurado en el servidor (falta GEMINI_API_KEY)",
          503,
          "ASSISTANT_NOT_CONFIGURED"
        );
      }

      const parsed = interpretAssistantRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        const msg = parsed.error.issues.map((i) => i.message).join("; ");
        throw new AppError(msg || "Solicitud inválida", 400, "VALIDATION_ERROR");
      }

      const { text, audioBase64, audioMimeType, currentDraft, history } = parsed.data;
      const audio = audioBase64
        ? sanitizeAudioInput(audioBase64, audioMimeType)
        : undefined;

      const catalog = await buildUserCatalog(userID);
      const interpretation = await interpretUserMessageWithGemini({
        text: text?.trim() || undefined,
        audio,
        catalog,
        currentDraft: (currentDraft as BotDraftPayload | null) ?? null,
        history: history as ConversationTurn[],
      });

      // If Gemini proposed a confirmation batch, validate every action with Zod first
      if (
        interpretation.mode === "confirm_batch" &&
        interpretation.actions.length > 0
      ) {
        const validationErrors: string[] = [];
        for (const act of interpretation.actions) {
          const check = validateProposedAction(act);
          if (!check.ok) {
            validationErrors.push(`• ${act.summary}: ${check.error}`);
          }
        }

        if (validationErrors.length > 0) {
          return sendSuccess(res, {
            mode: "ask_missing",
            transcript: interpretation.transcript ?? null,
            replyText: `Necesito aclarar un detalle antes de guardar:\n${validationErrors.join(
              "\n"
            )}\n\nDecime o escribime el dato correcto para actualizar el borrador.`,
            actions: interpretation.actions,
          });
        }
      }

      return sendSuccess(res, {
        mode: interpretation.mode,
        transcript: interpretation.transcript ?? null,
        replyText: interpretation.replyText,
        actions: interpretation.actions,
      });
    } catch (error) {
      next(error);
    }
  },

  confirm: async (req: Request, res: Response, next: NextFunction) => {
    try {
      const userID = req.user?.id;
      if (!userID) {
        throw new AppError("Usuario no autenticado", 401, "UNAUTHORIZED");
      }

      const parsed = confirmAssistantRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        const msg = parsed.error.issues.map((i) => i.message).join("; ");
        throw new AppError(msg || "Lote de acciones inválido", 400, "VALIDATION_ERROR");
      }

      const actions: ProposedBotAction[] = parsed.data.actions.map((a, idx) => ({
        id: a.id || String(idx + 1),
        tool: a.tool as Phase1ToolName,
        summary: a.summary,
        params: a.params,
        createEntityName: a.createEntityName ?? null,
        dueDateResolved: a.dueDateResolved,
      }));

      const { succeeded, failed } = await executeActionBatch(
        userID,
        actions,
        productionExecutors
      );

      const remainingActions = failed.map((f, idx) => ({
        ...f.action,
        id: String(idx + 1),
      }));

      return sendSuccess(res, {
        succeeded: succeeded.map((r) => ({
          id: r.action.id,
          summary: r.action.summary,
          message: r.message,
        })),
        failed: failed.map((r) => ({
          action: r.action,
          message: r.message,
        })),
        remainingActions,
        allSucceeded: failed.length === 0,
      });
    } catch (error) {
      next(error);
    }
  },
};
