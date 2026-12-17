"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.updateTransactionCategorySchema = exports.updateTransactionSchema = exports.payInstallmentsBatchSchema = exports.payInstallmentSchema = exports.createTransactionSchema = void 0;
const zod_1 = __importDefault(require("zod"));
const optionalUuid = zod_1.default
    .string()
    .uuid("Formato de ID inválido")
    .nullable()
    .optional()
    .or(zod_1.default.literal("").transform(() => null));
exports.createTransactionSchema = zod_1.default.object({
    type: zod_1.default.enum(["Income", "Expense", "Transfer"]),
    amount: zod_1.default
        .number({ message: "El monto debe ser un número" })
        .int("El monto debe ser un número entero")
        .positive("El monto debe ser positivo y mayor a 0")
        .max(1000000000, "El monto no puede superar 1.000.000.000"),
    accountID: zod_1.default.string().uuid("ID de cuenta inválido"),
    toAccountID: optionalUuid,
    categoryID: optionalUuid,
    entityID: optionalUuid,
    date: zod_1.default
        .string({ message: "La fecha es obligatoria" })
        .regex(/^\d{4}-\d{2}-\d{2}$/, "La fecha debe tener formato YYYY-MM-DD"),
    description: zod_1.default.string().min(1, "La descripción es obligatoria").max(255, "Máximo 255 caracteres"),
    installments: zod_1.default.number().int().min(1).max(72).optional().default(1),
    status: zod_1.default.enum(["completed", "pending"]).optional().default("completed"),
});
const optionalExtraFeeAmount = zod_1.default
    .number({ message: "El cargo adicional debe ser un número" })
    .int("El cargo adicional debe ser un número entero")
    .min(0, "El cargo adicional no puede ser negativo")
    .max(1000000000, "El cargo adicional no puede superar 1.000.000.000")
    .optional()
    .default(0);
exports.payInstallmentSchema = zod_1.default
    .object({
    accountID: zod_1.default.string().min(1, "ID de cuenta inválido").optional(),
    accountId: zod_1.default.string().min(1, "ID de cuenta inválido").optional(),
    extraFeeAmount: optionalExtraFeeAmount,
})
    .refine((data) => Boolean(data.accountID || data.accountId), {
    message: "La cuenta de pago es obligatoria",
    path: ["accountID"],
});
exports.payInstallmentsBatchSchema = zod_1.default
    .object({
    transactionIds: zod_1.default
        .array(zod_1.default.string().uuid("ID de cuota inválido"))
        .min(1, "Debe seleccionar al menos una cuota")
        .max(100, "Máximo 100 cuotas por operación"),
    accountID: zod_1.default.string().min(1, "ID de cuenta inválido").optional(),
    accountId: zod_1.default.string().min(1, "ID de cuenta inválido").optional(),
    extraFeeAmount: optionalExtraFeeAmount,
})
    .refine((data) => Boolean(data.accountID || data.accountId), {
    message: "La cuenta de pago es obligatoria",
    path: ["accountID"],
});
exports.updateTransactionSchema = zod_1.default.object({
    type: zod_1.default.enum(["Income", "Expense", "Transfer"]).optional(),
    amount: zod_1.default
        .number({ message: "El monto debe ser un número" })
        .int("El monto debe ser un número entero")
        .positive("El monto debe ser positivo y mayor a 0")
        .max(1000000000, "El monto no puede superar 1.000.000.000")
        .optional(),
    accountID: zod_1.default.string().uuid("ID de cuenta inválido").optional(),
    toAccountID: optionalUuid,
    categoryID: optionalUuid,
    entityID: optionalUuid,
    date: zod_1.default
        .string()
        .regex(/^\d{4}-\d{2}-\d{2}$/, "La fecha debe tener formato YYYY-MM-DD")
        .optional(),
    description: zod_1.default.string().min(1, "La descripción no puede estar vacía").max(255, "Máximo 255 caracteres").optional(),
    installments: zod_1.default.number().int().min(1).max(72).optional(),
});
exports.updateTransactionCategorySchema = zod_1.default.object({
    categoryID: optionalUuid,
});
