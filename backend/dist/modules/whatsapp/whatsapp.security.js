"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.extractIncomingWhatsAppMessages = exports.generateLinkCode = exports.normalizePhoneNumber = exports.verifyMetaSignature = void 0;
const node_crypto_1 = __importDefault(require("node:crypto"));
/**
 * Verifies Meta's `X-Hub-Signature-256` HMAC over the exact raw request body bytes.
 * Fails closed whenever appSecret, signatureHeader, or hex format is missing/invalid.
 */
const verifyMetaSignature = (rawBody, signatureHeader, appSecret) => {
    if (!rawBody || !signatureHeader || !appSecret)
        return false;
    if (!signatureHeader.startsWith("sha256="))
        return false;
    const providedHex = signatureHeader.slice("sha256=".length).trim();
    if (!/^[a-fA-F0-9]{64}$/.test(providedHex))
        return false;
    const expectedHex = node_crypto_1.default
        .createHmac("sha256", appSecret)
        .update(rawBody)
        .digest("hex");
    const providedBuf = Buffer.from(providedHex, "hex");
    const expectedBuf = Buffer.from(expectedHex, "hex");
    if (providedBuf.length !== expectedBuf.length)
        return false;
    return node_crypto_1.default.timingSafeEqual(providedBuf, expectedBuf);
};
exports.verifyMetaSignature = verifyMetaSignature;
/** Normalizes any phone string to digits only (E.164 without '+'). */
const normalizePhoneNumber = (raw) => raw.replace(/\D/g, "");
exports.normalizePhoneNumber = normalizePhoneNumber;
/** Generates a cryptographically secure 6-digit numeric linking code. */
const generateLinkCode = () => String(node_crypto_1.default.randomInt(100000, 1000000));
exports.generateLinkCode = generateLinkCode;
const sanitizeMimeType = (raw) => {
    if (!raw)
        return "audio/ogg";
    return raw.split(";")[0].trim().toLowerCase() || "audio/ogg";
};
/**
 * Extracts normalized text, audio, and interactive button replies from a Meta
 * WhatsApp Cloud API webhook payload, ignoring status updates and unsupported types.
 */
const extractIncomingWhatsAppMessages = (payload) => {
    if (!payload || typeof payload !== "object")
        return [];
    const root = payload;
    if (root.object !== "whatsapp_business_account" || !Array.isArray(root.entry)) {
        return [];
    }
    const results = [];
    for (const entry of root.entry) {
        const changes = entry?.changes;
        if (!Array.isArray(changes))
            continue;
        for (const change of changes) {
            const value = change?.value;
            if (!value || !Array.isArray(value.messages))
                continue;
            const contactsMap = new Map();
            if (Array.isArray(value.contacts)) {
                for (const c of value.contacts) {
                    if (c?.wa_id && c?.profile?.name) {
                        contactsMap.set((0, exports.normalizePhoneNumber)(c.wa_id), c.profile.name);
                    }
                }
            }
            for (const msg of value.messages) {
                const wamid = typeof msg.id === "string" ? msg.id : "";
                const rawFrom = typeof msg.from === "string" ? msg.from : "";
                const from = (0, exports.normalizePhoneNumber)(rawFrom);
                if (!wamid || !from)
                    continue;
                const profileName = contactsMap.get(from);
                const msgType = msg.type;
                if (msgType === "text") {
                    const textBody = msg.text?.body;
                    if (typeof textBody === "string" && textBody.trim()) {
                        results.push({
                            wamid,
                            from,
                            profileName,
                            kind: "text",
                            text: textBody.trim(),
                        });
                    }
                }
                else if (msgType === "audio") {
                    const audio = msg.audio;
                    if (audio?.id) {
                        results.push({
                            wamid,
                            from,
                            profileName,
                            kind: "audio",
                            mediaId: audio.id,
                            mimeType: sanitizeMimeType(audio.mime_type),
                        });
                    }
                }
                else if (msgType === "interactive") {
                    const interactive = msg.interactive;
                    if (interactive?.type === "button_reply" &&
                        interactive.button_reply?.id) {
                        results.push({
                            wamid,
                            from,
                            profileName,
                            kind: "button",
                            buttonId: interactive.button_reply.id,
                            buttonTitle: interactive.button_reply.title || "",
                        });
                    }
                }
            }
        }
    }
    return results;
};
exports.extractIncomingWhatsAppMessages = extractIncomingWhatsAppMessages;
