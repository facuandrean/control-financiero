import z from "zod";
import type {
  ActionExecutionResult,
  Phase1ToolName,
  ProposedBotAction,
} from "./whatsapp.types";

const dateRegex = /^\d{4}-\d{2}-\d{2}$/;

const optionalUuid = z
  .string()
  .uuid("ID inválido")
  .nullable()
  .optional()
  .or(z.literal("").transform(() => null));

export const createTransactionToolSchema = z.object({
  type: z.enum(["Income", "Expense", "Transfer"]),
  amount: z
    .number()
    .int("El monto debe ser un número entero en ARS")
    .positive("El monto debe ser mayor a 0")
    .max(1000000000),
  accountID: z.string().uuid("Cuenta inválida"),
  toAccountID: optionalUuid,
  categoryID: optionalUuid,
  entityID: optionalUuid,
  date: z.string().regex(dateRegex, "Fecha inválida (YYYY-MM-DD)"),
  description: z.string().min(1, "Descripción obligatoria").max(255),
  installments: z.number().int().min(1).max(72).optional().default(1),
});

export const payCardInstallmentToolSchema = z.object({
  transactionID: z.string().uuid("ID de cuota de tarjeta inválido"),
  accountID: z.string().uuid("Cuenta pagadora inválida"),
});

export const payDebtInstallmentToolSchema = z.object({
  installmentID: z.string().uuid("ID de cuota de deuda inválido"),
  accountID: optionalUuid,
  date: z.string().regex(dateRegex, "Fecha inválida (YYYY-MM-DD)").optional(),
});

export const createDebtOrChargeToolSchema = z.object({
  entityID: optionalUuid,
  type: z.enum(["Payable", "Receivable"]),
  amount: z
    .number()
    .int("El monto debe ser un número entero en ARS")
    .positive("El monto debe ser mayor a 0")
    .max(1000000000),
  description: z.string().min(1, "Descripción obligatoria").max(255),
  date: z.string().regex(dateRegex, "Fecha inválida (YYYY-MM-DD)"),
  accountID: optionalUuid,
  installments: z.number().int().min(1).max(72).optional().default(1),
  firstDueDate: z
    .string()
    .regex(dateRegex, "Fecha de 1° cuota inválida")
    .nullable()
    .optional(),
});

export const recordDebtPaymentToolSchema = z.object({
  debtID: z.string().uuid("ID de deuda inválido"),
  amount: z
    .number()
    .int("El monto debe ser un número entero en ARS")
    .positive("El monto debe ser mayor a 0")
    .max(1000000000),
  description: z.string().min(1, "Descripción obligatoria").max(255),
  date: z.string().regex(dateRegex, "Fecha inválida (YYYY-MM-DD)"),
  accountID: optionalUuid,
});

export type CreateTransactionToolParams = z.infer<typeof createTransactionToolSchema>;
export type PayCardInstallmentToolParams = z.infer<typeof payCardInstallmentToolSchema>;
export type PayDebtInstallmentToolParams = z.infer<typeof payDebtInstallmentToolSchema>;
export type CreateDebtOrChargeToolParams = z.infer<typeof createDebtOrChargeToolSchema>;
export type RecordDebtPaymentToolParams = z.infer<typeof recordDebtPaymentToolSchema>;

export interface BotToolDefinition {
  name: Phase1ToolName;
  description: string;
  schema: z.ZodTypeAny;
}

/**
 * Modular Phase 1 BotToolRegistry.
 * Adding Phase 2 tools (catalog CRUD, queries, UPDATE/DELETE) only requires
 * registering new definitions here and wiring their executor.
 */
export const BOT_TOOL_REGISTRY: Record<Phase1ToolName, BotToolDefinition> = {
  create_transaction: {
    name: "create_transaction",
    description:
      "Registra un Ingreso (Income), Egreso (Expense), Transferencia (Transfer) o compra con Tarjeta de Crédito. Claves exactas en params: { type: 'Income'|'Expense'|'Transfer', amount: entero, accountID: uuid, toAccountID?: uuid|null (obligatorio en Transfer), categoryID?: uuid|null, entityID?: uuid|null, date: 'YYYY-MM-DD', description: string, installments?: 1..72 }.",
    schema: createTransactionToolSchema,
  },
  pay_credit_card_installment: {
    name: "pay_credit_card_installment",
    description:
      "Paga una cuota pendiente de Tarjeta de Crédito. Claves exactas en params: { transactionID: uuid (de pendingCardInstallments), accountID: uuid (cuenta de activo, nunca otra tarjeta) }.",
    schema: payCardInstallmentToolSchema,
  },
  pay_debt_installment: {
    name: "pay_debt_installment",
    description:
      "Paga o cobra una cuota pendiente de Deuda/Cobro. Claves exactas en params: { installmentID: uuid (de pendingDebtInstallments), accountID?: uuid|null (null = solo libreta, nunca tarjeta), date?: 'YYYY-MM-DD' }.",
    schema: payDebtInstallmentToolSchema,
  },
  create_debt_or_charge: {
    name: "create_debt_or_charge",
    description:
      "Crea una nueva deuda (Payable = yo debo, Receivable = me deben) o añade un cargo a una deuda abierta existente. Claves exactas en params: { entityID?: uuid|null (si es nueva usar createEntityName), type: 'Payable'|'Receivable', amount: entero, description: string, date: 'YYYY-MM-DD', accountID?: uuid|null, installments?: 1..72, firstDueDate?: 'YYYY-MM-DD'|null }.",
    schema: createDebtOrChargeToolSchema,
  },
  record_debt_payment: {
    name: "record_debt_payment",
    description:
      "Registra un pago o cobro manual sobre una deuda abierta. Claves exactas en params: { debtID: uuid (de openDebts), amount: entero, description: string, date: 'YYYY-MM-DD', accountID?: uuid|null }.",
    schema: recordDebtPaymentToolSchema,
  },
};

export interface BotToolExecutors {
  createEntity: (userID: string, name: string) => Promise<{ id: string; name: string }>;
  createTransaction: (
    userID: string,
    params: CreateTransactionToolParams
  ) => Promise<void>;
  payCardInstallment: (
    userID: string,
    params: PayCardInstallmentToolParams
  ) => Promise<void>;
  payDebtInstallment: (
    userID: string,
    params: PayDebtInstallmentToolParams
  ) => Promise<void>;
  createDebtOrCharge: (
    userID: string,
    params: CreateDebtOrChargeToolParams & { entityID: string }
  ) => Promise<void>;
  recordDebtPayment: (
    userID: string,
    params: RecordDebtPaymentToolParams
  ) => Promise<void>;
}

export const validateProposedAction = (
  action: ProposedBotAction
): { ok: true; data: unknown } | { ok: false; error: string } => {
  const def = BOT_TOOL_REGISTRY[action.tool];
  if (!def) {
    return { ok: false, error: `Herramienta no soportada: ${String(action.tool)}` };
  }

  const parsed = def.schema.safeParse(action.params);
  if (!parsed.success) {
    const msg = parsed.error.issues.map((i) => i.message).join("; ");
    return { ok: false, error: msg || "Parámetros inválidos" };
  }

  if (action.tool === "create_transaction") {
    const tx = parsed.data as CreateTransactionToolParams;
    if (tx.type === "Transfer" && !tx.toAccountID) {
      return { ok: false, error: "Falta la cuenta destino para la transferencia" };
    }
    if (tx.installments > 1 && tx.amount < tx.installments) {
      return {
        ok: false,
        error: "El monto total debe ser al menos igual a la cantidad de cuotas",
      };
    }
  }

  if (action.tool === "create_debt_or_charge") {
    const debt = parsed.data as CreateDebtOrChargeToolParams;
    if (!debt.entityID && !action.createEntityName?.trim()) {
      return {
        ok: false,
        error: "Falta la persona/entidad para registrar la deuda o cargo",
      };
    }
    if (debt.installments > 1 && debt.amount < debt.installments) {
      return {
        ok: false,
        error: "El monto total debe ser al menos igual a la cantidad de cuotas",
      };
    }
  }

  return { ok: true, data: parsed.data };
};

/**
 * Executes a confirmed batch with partial execution semantics:
 * - Valid actions are persisted independently.
 * - Any new entity requested via `createEntityName` is created at most once per batch
 *   and reused if multiple actions reference the same entity name.
 * - Failed actions are returned with their exact business error message so the engine
 *   can keep only failed items in draft for user correction.
 */
export const executeActionBatch = async (
  userID: string,
  actions: ProposedBotAction[],
  executors: BotToolExecutors
): Promise<{
  succeeded: ActionExecutionResult[];
  failed: ActionExecutionResult[];
}> => {
  const succeeded: ActionExecutionResult[] = [];
  const failed: ActionExecutionResult[] = [];
  const createdEntityCache = new Map<string, string>();

  const resolveOrCreateEntity = async (
    existingId: string | null | undefined,
    createEntityName: string | null | undefined
  ): Promise<string | null> => {
    if (existingId) return existingId;
    const trimmed = createEntityName?.trim();
    if (!trimmed) return null;

    const cacheKey = trimmed.toLowerCase();
    const cached = createdEntityCache.get(cacheKey);
    if (cached) return cached;

    const created = await executors.createEntity(userID, trimmed);
    createdEntityCache.set(cacheKey, created.id);
    return created.id;
  };

  for (const action of actions) {
    const validation = validateProposedAction(action);
    if (!validation.ok) {
      failed.push({ action, ok: false, message: validation.error });
      continue;
    }

    try {
      switch (action.tool) {
        case "create_transaction": {
          const params = validation.data as CreateTransactionToolParams;
          const entityID = await resolveOrCreateEntity(
            params.entityID,
            action.createEntityName
          );
          await executors.createTransaction(userID, { ...params, entityID });
          succeeded.push({ action, ok: true, message: "Registrado" });
          break;
        }
        case "pay_credit_card_installment": {
          const params = validation.data as PayCardInstallmentToolParams;
          await executors.payCardInstallment(userID, params);
          succeeded.push({ action, ok: true, message: "Cuota pagada" });
          break;
        }
        case "pay_debt_installment": {
          const params = validation.data as PayDebtInstallmentToolParams;
          await executors.payDebtInstallment(userID, params);
          succeeded.push({ action, ok: true, message: "Cuota de deuda registrada" });
          break;
        }
        case "create_debt_or_charge": {
          const params = validation.data as CreateDebtOrChargeToolParams;
          const entityID = await resolveOrCreateEntity(
            params.entityID,
            action.createEntityName
          );
          if (!entityID) {
            throw new Error("No se pudo resolver la entidad para la deuda");
          }
          await executors.createDebtOrCharge(userID, { ...params, entityID });
          succeeded.push({ action, ok: true, message: "Deuda/cargo registrado" });
          break;
        }
        case "record_debt_payment": {
          const params = validation.data as RecordDebtPaymentToolParams;
          await executors.recordDebtPayment(userID, params);
          succeeded.push({ action, ok: true, message: "Pago/cobro registrado" });
          break;
        }
      }
    } catch (err: unknown) {
      const msg =
        err instanceof Error ? err.message : "Error inesperado al ejecutar la operación";
      failed.push({ action, ok: false, message: msg });
    }
  }

  return { succeeded, failed };
};

/** Formats a clear, concise numbered confirmation message for WhatsApp. */
export const formatBatchConfirmationMessage = (
  actions: ProposedBotAction[],
  transcript?: string | null
): string => {
  const lines: string[] = [];

  if (transcript?.trim()) {
    lines.push(`🎙️ _Escuché: "${transcript.trim()}"_`);
    lines.push("");
  }

  lines.push(
    actions.length === 1
      ? "📋 *Confirmá esta operación:*"
      : `📋 *Confirmá estas ${actions.length} operaciones:*`
  );

  const newEntities = new Set<string>();
  actions.forEach((act, idx) => {
    lines.push(`${idx + 1}. ${act.summary}`);
    if (act.createEntityName?.trim()) {
      newEntities.add(act.createEntityName.trim());
    }
  });

  if (newEntities.size > 0) {
    lines.push("");
    for (const name of newEntities) {
      lines.push(`✨ Se creará la entidad nueva: *${name}*`);
    }
  }

  lines.push("");
  lines.push(
    "Tocá *Confirmar* para guardar, *Cancelar* para descartar, o escribime/mandame un audio si querés corregir algo."
  );

  return lines.join("\n");
};
