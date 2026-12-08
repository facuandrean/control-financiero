"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.formatBatchConfirmationMessage = exports.executeActionBatch = exports.validateProposedAction = exports.BOT_TOOL_REGISTRY = exports.recordDebtPaymentToolSchema = exports.createDebtOrChargeToolSchema = exports.payDebtInstallmentToolSchema = exports.payCardInstallmentToolSchema = exports.createTransactionToolSchema = void 0;
const zod_1 = __importDefault(require("zod"));
const dateRegex = /^\d{4}-\d{2}-\d{2}$/;
const optionalUuid = zod_1.default
    .string()
    .uuid("ID inválido")
    .nullable()
    .optional()
    .or(zod_1.default.literal("").transform(() => null));
exports.createTransactionToolSchema = zod_1.default.object({
    type: zod_1.default.enum(["Income", "Expense", "Transfer"]),
    amount: zod_1.default
        .number()
        .int("El monto debe ser un número entero en ARS")
        .positive("El monto debe ser mayor a 0")
        .max(1000000000),
    accountID: zod_1.default.string().uuid("Cuenta inválida"),
    toAccountID: optionalUuid,
    categoryID: optionalUuid,
    entityID: optionalUuid,
    date: zod_1.default.string().regex(dateRegex, "Fecha inválida (YYYY-MM-DD)"),
    description: zod_1.default.string().min(1, "Descripción obligatoria").max(255),
    installments: zod_1.default.number().int().min(1).max(72).optional().default(1),
});
exports.payCardInstallmentToolSchema = zod_1.default.object({
    transactionID: zod_1.default.string().uuid("ID de cuota de tarjeta inválido"),
    accountID: zod_1.default.string().uuid("Cuenta pagadora inválida"),
});
exports.payDebtInstallmentToolSchema = zod_1.default.object({
    installmentID: zod_1.default.string().uuid("ID de cuota de deuda inválido"),
    accountID: optionalUuid,
    date: zod_1.default.string().regex(dateRegex, "Fecha inválida (YYYY-MM-DD)").optional(),
});
exports.createDebtOrChargeToolSchema = zod_1.default.object({
    entityID: optionalUuid,
    type: zod_1.default.enum(["Payable", "Receivable"]),
    amount: zod_1.default
        .number()
        .int("El monto debe ser un número entero en ARS")
        .positive("El monto debe ser mayor a 0")
        .max(1000000000),
    description: zod_1.default.string().min(1, "Descripción obligatoria").max(255),
    date: zod_1.default.string().regex(dateRegex, "Fecha inválida (YYYY-MM-DD)"),
    accountID: optionalUuid,
    installments: zod_1.default.number().int().min(1).max(72).optional().default(1),
    firstDueDate: zod_1.default
        .string()
        .regex(dateRegex, "Fecha de 1° cuota inválida")
        .nullable()
        .optional(),
});
exports.recordDebtPaymentToolSchema = zod_1.default.object({
    debtID: zod_1.default.string().uuid("ID de deuda inválido"),
    amount: zod_1.default
        .number()
        .int("El monto debe ser un número entero en ARS")
        .positive("El monto debe ser mayor a 0")
        .max(1000000000),
    description: zod_1.default.string().min(1, "Descripción obligatoria").max(255),
    date: zod_1.default.string().regex(dateRegex, "Fecha inválida (YYYY-MM-DD)"),
    accountID: optionalUuid,
});
/**
 * Modular Phase 1 BotToolRegistry.
 * Adding Phase 2 tools (catalog CRUD, queries, UPDATE/DELETE) only requires
 * registering new definitions here and wiring their executor.
 */
exports.BOT_TOOL_REGISTRY = {
    create_transaction: {
        name: "create_transaction",
        description: "Registra un Ingreso (Income), Egreso (Expense), Transferencia (Transfer) o compra con Tarjeta de Crédito. Claves exactas en params: { type: 'Income'|'Expense'|'Transfer', amount: entero, accountID: uuid, toAccountID?: uuid|null (obligatorio en Transfer), categoryID?: uuid|null, entityID?: uuid|null, date: 'YYYY-MM-DD', description: string, installments?: 1..72 }.",
        schema: exports.createTransactionToolSchema,
    },
    pay_credit_card_installment: {
        name: "pay_credit_card_installment",
        description: "Paga una cuota pendiente de Tarjeta de Crédito. Claves exactas en params: { transactionID: uuid (de pendingCardInstallments), accountID: uuid (cuenta de activo, nunca otra tarjeta) }.",
        schema: exports.payCardInstallmentToolSchema,
    },
    pay_debt_installment: {
        name: "pay_debt_installment",
        description: "Paga o cobra una cuota pendiente de Deuda/Cobro. Claves exactas en params: { installmentID: uuid (de pendingDebtInstallments), accountID?: uuid|null (null = solo libreta, nunca tarjeta), date?: 'YYYY-MM-DD' }.",
        schema: exports.payDebtInstallmentToolSchema,
    },
    create_debt_or_charge: {
        name: "create_debt_or_charge",
        description: "Crea una nueva deuda (Payable = yo debo, Receivable = me deben) o añade un cargo a una deuda abierta existente. Claves exactas en params: { entityID?: uuid|null (si es nueva usar createEntityName), type: 'Payable'|'Receivable', amount: entero, description: string, date: 'YYYY-MM-DD', accountID?: uuid|null, installments?: 1..72, firstDueDate?: 'YYYY-MM-DD'|null }.",
        schema: exports.createDebtOrChargeToolSchema,
    },
    record_debt_payment: {
        name: "record_debt_payment",
        description: "Registra un pago o cobro manual sobre una deuda abierta. Claves exactas en params: { debtID: uuid (de openDebts), amount: entero, description: string, date: 'YYYY-MM-DD', accountID?: uuid|null }.",
        schema: exports.recordDebtPaymentToolSchema,
    },
};
const validateProposedAction = (action) => {
    const def = exports.BOT_TOOL_REGISTRY[action.tool];
    if (!def) {
        return { ok: false, error: `Herramienta no soportada: ${String(action.tool)}` };
    }
    const parsed = def.schema.safeParse(action.params);
    if (!parsed.success) {
        const msg = parsed.error.issues.map((i) => i.message).join("; ");
        return { ok: false, error: msg || "Parámetros inválidos" };
    }
    if (action.tool === "create_transaction") {
        const tx = parsed.data;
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
        const debt = parsed.data;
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
exports.validateProposedAction = validateProposedAction;
/**
 * Executes a confirmed batch with partial execution semantics:
 * - Valid actions are persisted independently.
 * - Any new entity requested via `createEntityName` is created at most once per batch
 *   and reused if multiple actions reference the same entity name.
 * - Failed actions are returned with their exact business error message so the engine
 *   can keep only failed items in draft for user correction.
 */
const executeActionBatch = async (userID, actions, executors) => {
    const succeeded = [];
    const failed = [];
    const createdEntityCache = new Map();
    const resolveOrCreateEntity = async (existingId, createEntityName) => {
        if (existingId)
            return existingId;
        const trimmed = createEntityName?.trim();
        if (!trimmed)
            return null;
        const cacheKey = trimmed.toLowerCase();
        const cached = createdEntityCache.get(cacheKey);
        if (cached)
            return cached;
        const created = await executors.createEntity(userID, trimmed);
        createdEntityCache.set(cacheKey, created.id);
        return created.id;
    };
    for (const action of actions) {
        const validation = (0, exports.validateProposedAction)(action);
        if (!validation.ok) {
            failed.push({ action, ok: false, message: validation.error });
            continue;
        }
        try {
            switch (action.tool) {
                case "create_transaction": {
                    const params = validation.data;
                    const entityID = await resolveOrCreateEntity(params.entityID, action.createEntityName);
                    await executors.createTransaction(userID, { ...params, entityID });
                    succeeded.push({ action, ok: true, message: "Registrado" });
                    break;
                }
                case "pay_credit_card_installment": {
                    const params = validation.data;
                    await executors.payCardInstallment(userID, params);
                    succeeded.push({ action, ok: true, message: "Cuota pagada" });
                    break;
                }
                case "pay_debt_installment": {
                    const params = validation.data;
                    await executors.payDebtInstallment(userID, params);
                    succeeded.push({ action, ok: true, message: "Cuota de deuda registrada" });
                    break;
                }
                case "create_debt_or_charge": {
                    const params = validation.data;
                    const entityID = await resolveOrCreateEntity(params.entityID, action.createEntityName);
                    if (!entityID) {
                        throw new Error("No se pudo resolver la entidad para la deuda");
                    }
                    await executors.createDebtOrCharge(userID, { ...params, entityID });
                    succeeded.push({ action, ok: true, message: "Deuda/cargo registrado" });
                    break;
                }
                case "record_debt_payment": {
                    const params = validation.data;
                    await executors.recordDebtPayment(userID, params);
                    succeeded.push({ action, ok: true, message: "Pago/cobro registrado" });
                    break;
                }
            }
        }
        catch (err) {
            const msg = err instanceof Error ? err.message : "Error inesperado al ejecutar la operación";
            failed.push({ action, ok: false, message: msg });
        }
    }
    return { succeeded, failed };
};
exports.executeActionBatch = executeActionBatch;
/** Formats a clear, concise numbered confirmation message for WhatsApp. */
const formatBatchConfirmationMessage = (actions, transcript) => {
    const lines = [];
    if (transcript?.trim()) {
        lines.push(`🎙️ _Escuché: "${transcript.trim()}"_`);
        lines.push("");
    }
    lines.push(actions.length === 1
        ? "📋 *Confirmá esta operación:*"
        : `📋 *Confirmá estas ${actions.length} operaciones:*`);
    const newEntities = new Set();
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
    lines.push("Tocá *Confirmar* para guardar, *Cancelar* para descartar, o escribime/mandame un audio si querés corregir algo.");
    return lines.join("\n");
};
exports.formatBatchConfirmationMessage = formatBatchConfirmationMessage;
