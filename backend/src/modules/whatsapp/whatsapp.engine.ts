import crypto from "node:crypto";
import { and, eq, isNull, sql } from "drizzle-orm";
import { db } from "../../core/db/db";
import { config } from "../../config";
import { accountService } from "../accounts/accounts.service";
import { categoryService } from "../categories/categories.service";
import { entityService } from "../entities/entities.service";
import type { Entity } from "../entities/entities.types";
import { transactionService } from "../transactions/transactions.service";
import { debtService } from "../debts/debts.service";
import { dashboardService } from "../dashboard/dashboard.service";
import {
  botProcessedMessages,
  botSessions,
  whatsappLinkCodes,
  whatsappLinks,
} from "./whatsapp.schema";
import { generateLinkCode, normalizePhoneNumber } from "./whatsapp.security";
import {
  CANCEL_BUTTON_ID,
  CONFIRM_BUTTON_ID,
  whatsappChannel,
} from "./whatsapp.client";
import { getArgentinaToday } from "./whatsapp.date";
import {
  executeActionBatch,
  formatBatchConfirmationMessage,
  validateProposedAction,
  type BotToolExecutors,
} from "./whatsapp.tools";
import { interpretUserMessageWithGemini } from "./whatsapp.ai";
import type {
  BotDraftPayload,
  BotUserCatalog,
  ConversationTurn,
  IncomingWhatsAppMessage,
  MessagingChannel,
} from "./whatsapp.types";

const LINK_CODE_TTL_MS = 10 * 60 * 1000; // 10 minutes
const SESSION_TTL_MS = 15 * 60 * 1000; // 15 minutes

const isCreditCardAccount = (type?: string | null, tag?: string | null): boolean => {
  const t = (type || "").toLowerCase();
  const tg = (tag || "").toLowerCase();
  return (
    t.includes("crédito") ||
    t.includes("credito") ||
    t.includes("credit") ||
    tg.includes("crédito") ||
    tg.includes("credito") ||
    tg.includes("credit")
  );
};

export const buildUserCatalog = async (userID: string): Promise<BotUserCatalog> => {
  const today = getArgentinaToday();
  const [yearStr, monthStr] = today.split("-");

  const [allAccounts, allCategories, allEntities, allDebts, summary] =
    await Promise.all([
      accountService.getAllAccounts(userID).catch(() => []),
      categoryService.getAllCategories(userID).catch(() => []),
      entityService.getAllEntities(userID).catch(() => []),
      debtService.getDebts(userID).catch(() => []),
      dashboardService.getSummary(userID, Number(monthStr), Number(yearStr)).catch(() => null),
    ]);

  return {
    today,
    accounts: allAccounts
      .filter((a) => a.status === "Active")
      .map((a) => ({
        id: a.id,
        name: a.name,
        bank: a.bank,
        type: a.type,
        tag: a.tag,
        amount: a.amount ?? 0,
        closingDay: a.closingDay ?? null,
        dueDate: a.dueDate ?? null,
        isCreditCard: isCreditCardAccount(a.type, a.tag),
      })),
    categories: allCategories
      .filter((c) => c.status === "Active")
      .map((c) => ({ id: c.id, name: c.name })),
    entities: allEntities
      .filter((e) => e.status === "Active")
      .map((e) => ({ id: e.id, name: e.name })),
    openDebts: allDebts
      .filter((d) => d.status !== "Settled" && d.balance > 0 && Boolean(d.entityID))
      .map((d) => ({
        id: d.id,
        entityID: d.entityID as string,
        entityName: d.entity?.name || "Entidad",
        type: (d.type === "Receivable" ? "Receivable" : "Payable") as
          | "Payable"
          | "Receivable",
        balance: d.balance,
      })),
    pendingCardInstallments: (summary?.pendingInstallments || []).map((inst) => ({
      id: inst.id,
      description: inst.description,
      amount: inst.amount,
      date: inst.date,
      cardName: inst.cardName,
      bankName: inst.bankName || "",
    })),
    pendingDebtInstallments: (summary?.pendingDebtInstallments || []).map((inst) => ({
      id: inst.id,
      debtID: inst.debtID,
      debtType: inst.debtType,
      entityName: inst.entityName,
      description: inst.description,
      amount: inst.amount,
      dueDate: inst.dueDate,
    })),
  };
};

export const productionExecutors: BotToolExecutors = {
  createEntity: async (userID, name) => {
    const created = (await entityService.createEntity({ name, userID })) as Entity;
    if (!created?.id) {
      throw new Error("No se pudo crear la entidad");
    }
    return { id: created.id, name: created.name };
  },
  createTransaction: async (userID, params) => {
    await transactionService.createTransaction({
      type: params.type,
      amount: params.amount,
      accountID: params.accountID,
      toAccountID: params.toAccountID ?? null,
      categoryID: params.categoryID ?? null,
      entityID: params.entityID ?? null,
      date: params.date,
      description: params.description,
      installments: params.installments ?? 1,
      status: "completed",
      userID,
    });
  },
  payCardInstallment: async (userID, params) => {
    await transactionService.payInstallment(
      params.transactionID,
      params.accountID,
      userID
    );
  },
  payDebtInstallment: async (userID, params) => {
    await debtService.payDebtInstallment(params.installmentID, userID, {
      accountID: params.accountID ?? null,
      date: params.date || getArgentinaToday(),
    });
  },
  createDebtOrCharge: async (userID, params) => {
    const existingDebts = await debtService.getDebts(userID);
    const openMatch = existingDebts.find(
      (d) =>
        d.entityID === params.entityID &&
        d.type === params.type &&
        d.status !== "Settled"
    );

    const installments = params.installments ?? 1;
    const firstDueDate =
      installments > 1 ? params.firstDueDate || params.date : undefined;

    if (openMatch) {
      await debtService.addMovement(openMatch.id, userID, {
        type: "CHARGE",
        amount: params.amount,
        description: params.description,
        date: params.date,
        accountID: params.accountID ?? null,
        installments,
        firstDueDate,
      });
    } else {
      await debtService.createDebt({
        entityID: params.entityID,
        type: params.type,
        initialAmount: params.amount,
        description: params.description,
        installments,
        firstDueDate,
        userID,
      });
    }
  },
  recordDebtPayment: async (userID, params) => {
    await debtService.addMovement(params.debtID, userID, {
      type: "PAYMENT",
      amount: params.amount,
      description: params.description,
      date: params.date,
      accountID: params.accountID ?? null,
      installments: 1,
    });
  },
};

const isAffirmativeText = (text: string): boolean => {
  const normalized = text
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
  return ["si", "confirmar", "confirmo", "dale", "ok", "okay", "listo", "va"].includes(
    normalized
  );
};

const isCancelText = (text: string): boolean => {
  const normalized = text
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
  return ["no", "cancelar", "cancela", "descartar", "borrar"].includes(normalized);
};

export const whatsappLinkingService = {
  getLinkStatus: async (userID: string) => {
    const link = await db
      .select()
      .from(whatsappLinks)
      .where(eq(whatsappLinks.userID, userID))
      .get();

    return {
      linked: Boolean(link),
      phoneNumber: link?.phoneNumber ?? null,
      displayName: link?.displayName ?? null,
      linkedAt: link?.linkedAt ?? null,
      botPhoneDisplay: config.whatsappBotPhoneDisplay || null,
      configured: Boolean(
        config.whatsappPhoneNumberId &&
          config.whatsappAccessToken &&
          config.geminiApiKey
      ),
    };
  },

  createLinkCode: async (userID: string) => {
    // Remove previous unused codes for this user to keep table tidy
    await db
      .delete(whatsappLinkCodes)
      .where(and(eq(whatsappLinkCodes.userID, userID), isNull(whatsappLinkCodes.usedAt)));

    const expiresAt = new Date(Date.now() + LINK_CODE_TTL_MS).toISOString();

    for (let attempt = 0; attempt < 5; attempt++) {
      const code = generateLinkCode();
      try {
        await db.insert(whatsappLinkCodes).values({
          code,
          userID,
          expiresAt,
          createdAt: sql`datetime('now', '-3 hours')`,
        });

        const botDigits = normalizePhoneNumber(config.whatsappBotPhoneDisplay || "");
        const waLink = botDigits
          ? `https://wa.me/${botDigits}?text=${encodeURIComponent(`VINCULAR ${code}`)}`
          : null;

        return {
          code,
          expiresAt,
          waLink,
          botPhoneDisplay: botDigits || null,
        };
      } catch {
        // Retry on rare 6-digit primary-key collision
      }
    }

    throw new Error("No se pudo generar un código de vinculación, intentá nuevamente");
  },

  unlinkUser: async (userID: string) => {
    const existing = await db
      .select()
      .from(whatsappLinks)
      .where(eq(whatsappLinks.userID, userID))
      .get();

    if (existing) {
      await db.delete(botSessions).where(eq(botSessions.phoneNumber, existing.phoneNumber));
      await db.delete(whatsappLinks).where(eq(whatsappLinks.userID, userID));
    }
  },

  redeemLinkCode: async (
    code: string,
    phoneNumber: string,
    displayName?: string
  ): Promise<{ ok: true; userID: string } | { ok: false; reason: string }> => {
    const cleanPhone = normalizePhoneNumber(phoneNumber);
    const nowIso = new Date().toISOString();

    return await db.transaction(async (tx) => {
      const row = await tx
        .select()
        .from(whatsappLinkCodes)
        .where(eq(whatsappLinkCodes.code, code))
        .get();

      if (!row) {
        return { ok: false as const, reason: "Código inválido. Generá uno nuevo desde la app web." };
      }
      if (row.usedAt) {
        return { ok: false as const, reason: "Ese código ya fue utilizado. Generá uno nuevo desde la app web." };
      }
      if (row.expiresAt < nowIso) {
        return { ok: false as const, reason: "Ese código expiró (dura 10 minutos). Generá uno nuevo desde la app web." };
      }

      // Mark code used atomically (prevents concurrent double-redemption)
      const claimedCode = await tx
        .update(whatsappLinkCodes)
        .set({ usedAt: nowIso })
        .where(and(eq(whatsappLinkCodes.code, code), isNull(whatsappLinkCodes.usedAt)))
        .returning()
        .get();

      if (!claimedCode) {
        return {
          ok: false as const,
          reason: "Ese código ya fue utilizado. Generá uno nuevo desde la app web.",
        };
      }

      // Clear any previous link on this user or this phone number
      await tx.delete(whatsappLinks).where(eq(whatsappLinks.userID, row.userID));
      await tx.delete(whatsappLinks).where(eq(whatsappLinks.phoneNumber, cleanPhone));
      await tx.delete(botSessions).where(eq(botSessions.phoneNumber, cleanPhone));

      await tx.insert(whatsappLinks).values({
        id: crypto.randomUUID(),
        userID: row.userID,
        phoneNumber: cleanPhone,
        displayName: displayName || null,
        linkedAt: sql`datetime('now', '-3 hours')`,
        updatedAt: sql`datetime('now', '-3 hours')`,
      });

      return { ok: true as const, userID: row.userID };
    });
  },
};

const claimMessageIdempotently = async (
  wamid: string,
  phoneNumber: string
): Promise<boolean> => {
  try {
    const inserted = await db
      .insert(botProcessedMessages)
      .values({
        wamid,
        phoneNumber,
        processedAt: sql`datetime('now', '-3 hours')`,
      })
      .onConflictDoNothing()
      .returning()
      .get();
    return Boolean(inserted);
  } catch {
    return false;
  }
};

const loadActiveSession = async (
  phoneNumber: string
): Promise<{
  state: "collecting" | "awaiting_confirmation";
  draft: BotDraftPayload;
  history: ConversationTurn[];
} | null> => {
  const row = await db
    .select()
    .from(botSessions)
    .where(eq(botSessions.phoneNumber, phoneNumber))
    .get();

  if (!row) return null;

  if (row.expiresAt < new Date().toISOString()) {
    await db.delete(botSessions).where(eq(botSessions.phoneNumber, phoneNumber));
    return null;
  }

  try {
    return {
      state: row.state,
      draft: JSON.parse(row.draftJson) as BotDraftPayload,
      history: JSON.parse(row.historyJson || "[]") as ConversationTurn[],
    };
  } catch {
    await db.delete(botSessions).where(eq(botSessions.phoneNumber, phoneNumber));
    return null;
  }
};

const saveSession = async (
  phoneNumber: string,
  userID: string,
  state: "collecting" | "awaiting_confirmation",
  draft: BotDraftPayload,
  history: ConversationTurn[]
) => {
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS).toISOString();
  const boundedHistory = history.slice(-8);

  await db
    .insert(botSessions)
    .values({
      phoneNumber,
      userID,
      state,
      draftJson: JSON.stringify(draft),
      historyJson: JSON.stringify(boundedHistory),
      expiresAt,
      updatedAt: sql`datetime('now', '-3 hours')`,
    })
    .onConflictDoUpdate({
      target: botSessions.phoneNumber,
      set: {
        userID,
        state,
        draftJson: JSON.stringify(draft),
        historyJson: JSON.stringify(boundedHistory),
        expiresAt,
        updatedAt: sql`datetime('now', '-3 hours')`,
      },
    });
};

const clearSession = async (phoneNumber: string) => {
  await db.delete(botSessions).where(eq(botSessions.phoneNumber, phoneNumber));
};

export const handleIncomingWhatsAppMessage = async (
  message: IncomingWhatsAppMessage,
  channel: MessagingChannel = whatsappChannel
): Promise<void> => {
  const claimed = await claimMessageIdempotently(message.wamid, message.from);
  if (!claimed) {
    return; // Duplicate Meta webhook delivery — safely ignore
  }

  await channel.markAsRead(message.wamid);

  // 1. Check account-linking command (`VINCULAR 123456`)
  if (message.kind === "text") {
    const linkMatch = message.text.trim().match(/^vincular\s+(\d{6})$/i);
    if (linkMatch) {
      const result = await whatsappLinkingService.redeemLinkCode(
        linkMatch[1],
        message.from,
        message.profileName
      );
      if (result.ok) {
        await channel.sendText(
          message.from,
          "✅ *¡WhatsApp vinculado correctamente!*\n\nYa podés enviarme mensajes o audios para registrar ingresos, egresos, transferencias, compras con tarjeta en cuotas y pagos o cargos de deudas.\n\nEj: _\"Gasté 15 lucas en el súper con Mercado Pago\"_"
        );
      } else {
        await channel.sendText(message.from, `❌ ${result.reason}`);
      }
      return;
    }
  }

  // 2. Verify linked user
  const link = await db
    .select()
    .from(whatsappLinks)
    .where(eq(whatsappLinks.phoneNumber, message.from))
    .get();

  if (!link) {
    await channel.sendText(
      message.from,
      "👋 Tu número todavía no está vinculado a *Control Financiero*.\n\nIngresá a la aplicación web, tocá *Vincular WhatsApp* en el menú lateral y enviame el código de 6 dígitos que te aparece."
    );
    return;
  }

  const userID = link.userID;
  const session = await loadActiveSession(message.from);

  // 3. Handle Confirmation / Cancellation if a draft is awaiting confirmation
  if (session?.state === "awaiting_confirmation" && session.draft.actions.length > 0) {
    const isConfirm =
      (message.kind === "button" && message.buttonId === CONFIRM_BUTTON_ID) ||
      (message.kind === "text" && isAffirmativeText(message.text));

    const isCancel =
      (message.kind === "button" && message.buttonId === CANCEL_BUTTON_ID) ||
      (message.kind === "text" && isCancelText(message.text));

    if (isCancel) {
      await clearSession(message.from);
      await channel.sendText(
        message.from,
        "🗑️ Operación cancelada. No se guardó ningún registro."
      );
      return;
    }

    if (isConfirm) {
      const { succeeded, failed } = await executeActionBatch(
        userID,
        session.draft.actions,
        productionExecutors
      );

      if (failed.length === 0) {
        await clearSession(message.from);
        const okLines = succeeded.map((r, i) => `${i + 1}. ✅ ${r.action.summary}`);
        await channel.sendText(
          message.from,
          `🎉 *¡Listo! Se guardaron ${succeeded.length} ${
            succeeded.length === 1 ? "operación" : "operaciones"
          }:*\n${okLines.join("\n")}`
        );
        return;
      }

      // Partial failure: keep ONLY failed actions in draft so user can fix and re-confirm
      const remainingActions = failed.map((f, idx) => ({
        ...f.action,
        id: String(idx + 1),
      }));

      const replyParts: string[] = [];
      if (succeeded.length > 0) {
        replyParts.push("✅ *Guardadas correctamente:*");
        succeeded.forEach((r) => replyParts.push(`• ${r.action.summary}`));
        replyParts.push("");
      }

      replyParts.push("⚠️ *No se pudieron guardar:*");
      failed.forEach((f, idx) => {
        replyParts.push(`${idx + 1}. ${f.action.summary}\n   ↳ _Motivo: ${f.message}_`);
      });
      replyParts.push("");
      replyParts.push(
        "Decime por texto o audio cómo querés corregir lo que falló (o tocá *Cancelar* para descartarlo)."
      );

      const partialSummary = replyParts.join("\n");
      await saveSession(
        message.from,
        userID,
        "awaiting_confirmation",
        { actions: remainingActions },
        [
          ...session.history,
          { role: "assistant", text: partialSummary },
        ]
      );

      await channel.sendConfirmationButtons(message.from, partialSummary);
      return;
    }
  }

  // 4. Interpret new message, missing-field answer, or draft edit via Gemini
  try {
    let audioMedia = undefined;
    if (message.kind === "audio") {
      audioMedia = await channel.downloadMedia(message.mediaId);
    } else if (message.kind === "button") {
      await channel.sendText(
        message.from,
        "⏳ Ese borrador ya expiró o fue procesado. Mandame un nuevo mensaje o audio cuando quieras."
      );
      return;
    }

    const catalog = await buildUserCatalog(userID);
    const interpretation = await interpretUserMessageWithGemini({
      text: message.kind === "text" ? message.text : undefined,
      audio: audioMedia,
      catalog,
      currentDraft: session?.draft ?? null,
      history: session?.history ?? [],
    });

    const userTurnText =
      message.kind === "text"
        ? message.text
        : `[Audio]: ${interpretation.transcript || "(audio recibido)"}`;

    if (interpretation.mode === "chat_reply") {
      await channel.sendText(
        message.from,
        interpretation.replyText ||
          "¡Hola! Mandame un texto o audio con el gasto, ingreso, transferencia o pago de cuota que quieras registrar."
      );
      return;
    }

    if (interpretation.mode === "ask_missing" || interpretation.actions.length === 0) {
      const question =
        interpretation.replyText ||
        "Me faltan algunos datos para armar el registro. ¿Me indicás el monto y la cuenta?";
      const transcriptPrefix =
        message.kind === "audio" && interpretation.transcript
          ? `🎙️ _Escuché: "${interpretation.transcript}"_\n\n`
          : "";

      await saveSession(
        message.from,
        userID,
        "collecting",
        {
          actions: interpretation.actions,
          missingFieldsQuestion: question,
        },
        [
          ...(session?.history ?? []),
          { role: "user", text: userTurnText },
          { role: "assistant", text: question },
        ]
      );

      await channel.sendText(message.from, `${transcriptPrefix}${question}`);
      return;
    }

    // Validate proposed actions with Zod before asking confirmation
    const validationErrors: string[] = [];
    for (const act of interpretation.actions) {
      const check = validateProposedAction(act);
      if (!check.ok) {
        validationErrors.push(`• ${act.summary}: ${check.error}`);
      }
    }

    if (validationErrors.length > 0) {
      const clarification = `Necesito aclarar un detalle antes de guardar:\n${validationErrors.join(
        "\n"
      )}\n\nRespondeme con el dato correcto para actualizar el borrador.`;

      await saveSession(
        message.from,
        userID,
        "collecting",
        {
          actions: interpretation.actions,
          missingFieldsQuestion: clarification,
        },
        [
          ...(session?.history ?? []),
          { role: "user", text: userTurnText },
          { role: "assistant", text: clarification },
        ]
      );

      await channel.sendText(message.from, clarification);
      return;
    }

    // Ready for confirmation!
    const confirmationBody = formatBatchConfirmationMessage(
      interpretation.actions,
      message.kind === "audio" ? interpretation.transcript : null
    );

    await saveSession(
      message.from,
      userID,
      "awaiting_confirmation",
      { actions: interpretation.actions },
      [
        ...(session?.history ?? []),
        { role: "user", text: userTurnText },
        { role: "assistant", text: confirmationBody },
      ]
    );

    await channel.sendConfirmationButtons(message.from, confirmationBody);
  } catch (err: unknown) {
    const errMsg =
      err instanceof Error ? err.message : "Error inesperado procesando el mensaje";
    console.error("[WhatsApp Bot] Error:", errMsg);
    await channel.sendText(
      message.from,
      "⚠️ No pude procesar tu mensaje en este momento. Intentá nuevamente en unos segundos."
    );
  }
};
