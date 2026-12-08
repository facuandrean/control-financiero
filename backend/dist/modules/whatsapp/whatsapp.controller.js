"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.whatsappController = void 0;
const node_crypto_1 = __importDefault(require("node:crypto"));
const functions_1 = require("@vercel/functions");
const config_1 = require("../../config");
const responses_1 = require("../../core/utils/responses");
const AppError_1 = require("../../core/utils/AppError");
const whatsapp_security_1 = require("./whatsapp.security");
const whatsapp_engine_1 = require("./whatsapp.engine");
const safeTokenEquals = (a, b) => {
    const bufA = Buffer.from(a, "utf8");
    const bufB = Buffer.from(b, "utf8");
    if (bufA.length !== bufB.length)
        return false;
    return node_crypto_1.default.timingSafeEqual(bufA, bufB);
};
const runInBackground = (promise) => {
    const safePromise = promise.catch((err) => {
        console.error("[WhatsApp Webhook] Unhandled background error:", err);
    });
    if (process.env.VERCEL) {
        try {
            (0, functions_1.waitUntil)(safePromise);
            return;
        }
        catch {
            // Fallback to direct detached execution outside Vercel Fluid Compute
        }
    }
    void safePromise;
};
exports.whatsappController = {
    /**
     * Meta Webhook Verification challenge (`GET /api/whatsapp/webhook`).
     */
    verifyWebhook: (req, res) => {
        if (!config_1.config.whatsappVerifyToken) {
            return res
                .status(503)
                .send("WhatsApp webhook verify token is not configured");
        }
        const mode = typeof req.query["hub.mode"] === "string" ? req.query["hub.mode"] : "";
        const token = typeof req.query["hub.verify_token"] === "string"
            ? req.query["hub.verify_token"]
            : "";
        const challenge = typeof req.query["hub.challenge"] === "string"
            ? req.query["hub.challenge"]
            : "";
        if (mode === "subscribe" && token && safeTokenEquals(token, config_1.config.whatsappVerifyToken)) {
            return res.status(200).send(challenge);
        }
        return res.sendStatus(403);
    },
    /**
     * Meta Incoming Webhook (`POST /api/whatsapp/webhook`).
     * Validates HMAC-SHA256 over raw body, responds 200 OK immediately, and processes
     * messages in the background via Vercel `waitUntil()`.
     */
    receiveWebhook: (req, res) => {
        if (!config_1.config.whatsappAppSecret) {
            return res
                .status(503)
                .json({ status: "error", message: "WhatsApp webhook secret not configured" });
        }
        const signature = typeof req.headers["x-hub-signature-256"] === "string"
            ? req.headers["x-hub-signature-256"]
            : undefined;
        if (!(0, whatsapp_security_1.verifyMetaSignature)(req.rawBody, signature, config_1.config.whatsappAppSecret)) {
            return res.status(401).json({ status: "error", message: "Invalid signature" });
        }
        const messages = (0, whatsapp_security_1.extractIncomingWhatsAppMessages)(req.body);
        // Respond 200 OK immediately so Meta never retries on slow audio/LLM turns
        res.sendStatus(200);
        if (messages.length === 0)
            return;
        runInBackground(Promise.allSettled(messages.map((msg) => (0, whatsapp_engine_1.handleIncomingWhatsAppMessage)(msg))));
    },
    getLinkStatus: async (req, res, next) => {
        try {
            const userID = req.user?.id;
            if (!userID) {
                throw new AppError_1.AppError("Usuario no autenticado", 401, "UNAUTHORIZED");
            }
            const status = await whatsapp_engine_1.whatsappLinkingService.getLinkStatus(userID);
            return (0, responses_1.sendSuccess)(res, status);
        }
        catch (error) {
            next(error);
        }
    },
    createLinkCode: async (req, res, next) => {
        try {
            const userID = req.user?.id;
            if (!userID) {
                throw new AppError_1.AppError("Usuario no autenticado", 401, "UNAUTHORIZED");
            }
            const result = await whatsapp_engine_1.whatsappLinkingService.createLinkCode(userID);
            return (0, responses_1.sendSuccess)(res, result, "Código de vinculación generado", 201);
        }
        catch (error) {
            next(error);
        }
    },
    unlinkWhatsApp: async (req, res, next) => {
        try {
            const userID = req.user?.id;
            if (!userID) {
                throw new AppError_1.AppError("Usuario no autenticado", 401, "UNAUTHORIZED");
            }
            await whatsapp_engine_1.whatsappLinkingService.unlinkUser(userID);
            return (0, responses_1.sendSuccess)(res, { unlinked: true });
        }
        catch (error) {
            next(error);
        }
    },
};
