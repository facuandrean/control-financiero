"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.assistantController = exports.sanitizeAudioInput = exports.confirmAssistantRequestSchema = exports.interpretAssistantRequestSchema = void 0;
const zod_1 = __importDefault(require("zod"));
const config_1 = require("../../config");
const AppError_1 = require("../../core/utils/AppError");
const responses_1 = require("../../core/utils/responses");
const whatsapp_ai_1 = require("./whatsapp.ai");
const whatsapp_tools_1 = require("./whatsapp.tools");
const whatsapp_engine_1 = require("./whatsapp.engine");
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
const proposedActionInputSchema = zod_1.default.object({
    id: zod_1.default.string().min(1).max(32),
    tool: zod_1.default.enum([
        "create_transaction",
        "pay_credit_card_installment",
        "pay_debt_installment",
        "create_debt_or_charge",
        "record_debt_payment",
    ]),
    summary: zod_1.default.string().min(1).max(400),
    params: zod_1.default.record(zod_1.default.string(), zod_1.default.unknown()),
    createEntityName: zod_1.default.string().max(120).nullable().optional(),
    dueDateResolved: zod_1.default.boolean().optional(),
});
exports.interpretAssistantRequestSchema = zod_1.default
    .object({
    text: zod_1.default.string().max(2000).optional(),
    audioBase64: zod_1.default.string().max(9_000_000).optional(),
    audioMimeType: zod_1.default.string().max(100).optional(),
    currentDraft: zod_1.default
        .object({
        actions: zod_1.default.array(proposedActionInputSchema).max(20),
        missingFieldsQuestion: zod_1.default.string().nullable().optional(),
    })
        .nullable()
        .optional(),
    history: zod_1.default
        .array(zod_1.default.object({
        role: zod_1.default.enum(["user", "assistant"]),
        text: zod_1.default.string().max(2000),
    }))
        .max(12)
        .optional()
        .default([]),
})
    .refine((data) => Boolean(data.text?.trim() || data.audioBase64?.trim()), { message: "Debés enviar un texto o un audio para interpretar" });
exports.confirmAssistantRequestSchema = zod_1.default.object({
    actions: zod_1.default
        .array(proposedActionInputSchema)
        .min(1, "No hay operaciones pendientes para confirmar")
        .max(20, "Máximo 20 operaciones por lote"),
});
const sanitizeAudioInput = (audioBase64, rawMimeType) => {
    // Strip optional data URI prefix (`data:audio/webm;base64,...`)
    const stripped = audioBase64.includes(",")
        ? audioBase64.slice(audioBase64.indexOf(",") + 1)
        : audioBase64;
    const cleanBase64 = stripped.replace(/\s+/g, "");
    const buffer = Buffer.from(cleanBase64, "base64");
    if (buffer.byteLength === 0) {
        throw new AppError_1.AppError("El audio recibido está vacío", 400, "EMPTY_AUDIO");
    }
    if (buffer.byteLength > MAX_AUDIO_DECODED_BYTES) {
        throw new AppError_1.AppError("El audio supera el tamaño máximo permitido (6 MB)", 400, "AUDIO_TOO_LARGE");
    }
    const baseMime = (rawMimeType || "audio/webm").split(";")[0].trim().toLowerCase();
    const isAllowed = allowedAudioMimePrefixes.some((p) => baseMime === p);
    const mimeType = isAllowed ? baseMime : "audio/webm";
    return { buffer, mimeType };
};
exports.sanitizeAudioInput = sanitizeAudioInput;
exports.assistantController = {
    getStatus: async (_req, res) => {
        return (0, responses_1.sendSuccess)(res, {
            configured: Boolean(config_1.config.geminiApiKey),
            model: config_1.config.geminiModel,
        });
    },
    interpret: async (req, res, next) => {
        try {
            const userID = req.user?.id;
            if (!userID) {
                throw new AppError_1.AppError("Usuario no autenticado", 401, "UNAUTHORIZED");
            }
            if (!config_1.config.geminiApiKey) {
                throw new AppError_1.AppError("El asistente IA todavía no está configurado en el servidor (falta GEMINI_API_KEY)", 503, "ASSISTANT_NOT_CONFIGURED");
            }
            const parsed = exports.interpretAssistantRequestSchema.safeParse(req.body);
            if (!parsed.success) {
                const msg = parsed.error.issues.map((i) => i.message).join("; ");
                throw new AppError_1.AppError(msg || "Solicitud inválida", 400, "VALIDATION_ERROR");
            }
            const { text, audioBase64, audioMimeType, currentDraft, history } = parsed.data;
            const audio = audioBase64
                ? (0, exports.sanitizeAudioInput)(audioBase64, audioMimeType)
                : undefined;
            const catalog = await (0, whatsapp_engine_1.buildUserCatalog)(userID);
            const interpretation = await (0, whatsapp_ai_1.interpretUserMessageWithGemini)({
                text: text?.trim() || undefined,
                audio,
                catalog,
                currentDraft: currentDraft ?? null,
                history: history,
            });
            // If Gemini proposed a confirmation batch, validate every action with Zod first
            if (interpretation.mode === "confirm_batch" &&
                interpretation.actions.length > 0) {
                const validationErrors = [];
                for (const act of interpretation.actions) {
                    const check = (0, whatsapp_tools_1.validateProposedAction)(act);
                    if (!check.ok) {
                        validationErrors.push(`• ${act.summary}: ${check.error}`);
                    }
                }
                if (validationErrors.length > 0) {
                    return (0, responses_1.sendSuccess)(res, {
                        mode: "ask_missing",
                        transcript: interpretation.transcript ?? null,
                        replyText: `Necesito aclarar un detalle antes de guardar:\n${validationErrors.join("\n")}\n\nDecime o escribime el dato correcto para actualizar el borrador.`,
                        actions: interpretation.actions,
                    });
                }
            }
            return (0, responses_1.sendSuccess)(res, {
                mode: interpretation.mode,
                transcript: interpretation.transcript ?? null,
                replyText: interpretation.replyText,
                actions: interpretation.actions,
            });
        }
        catch (error) {
            next(error);
        }
    },
    confirm: async (req, res, next) => {
        try {
            const userID = req.user?.id;
            if (!userID) {
                throw new AppError_1.AppError("Usuario no autenticado", 401, "UNAUTHORIZED");
            }
            const parsed = exports.confirmAssistantRequestSchema.safeParse(req.body);
            if (!parsed.success) {
                const msg = parsed.error.issues.map((i) => i.message).join("; ");
                throw new AppError_1.AppError(msg || "Lote de acciones inválido", 400, "VALIDATION_ERROR");
            }
            const actions = parsed.data.actions.map((a, idx) => ({
                id: a.id || String(idx + 1),
                tool: a.tool,
                summary: a.summary,
                params: a.params,
                createEntityName: a.createEntityName ?? null,
                dueDateResolved: a.dueDateResolved,
            }));
            const { succeeded, failed } = await (0, whatsapp_tools_1.executeActionBatch)(userID, actions, whatsapp_engine_1.productionExecutors);
            const remainingActions = failed.map((f, idx) => ({
                ...f.action,
                id: String(idx + 1),
            }));
            return (0, responses_1.sendSuccess)(res, {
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
        }
        catch (error) {
            next(error);
        }
    },
};
