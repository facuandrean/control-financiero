"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.whatsappChannel = exports.CANCEL_BUTTON_ID = exports.CONFIRM_BUTTON_ID = void 0;
const config_1 = require("../../config");
const MAX_AUDIO_BYTES = 10 * 1024 * 1024; // 10 MB safety cap
const INTERACTIVE_BODY_LIMIT = 1024;
exports.CONFIRM_BUTTON_ID = "btn_confirm";
exports.CANCEL_BUTTON_ID = "btn_cancel";
const getGraphBaseUrl = () => `https://graph.facebook.com/${config_1.config.whatsappGraphVersion}`;
const ensureConfigured = () => {
    if (!config_1.config.whatsappPhoneNumberId || !config_1.config.whatsappAccessToken) {
        throw new Error("WhatsApp Cloud API no está configurada (faltan WHATSAPP_PHONE_NUMBER_ID o WHATSAPP_ACCESS_TOKEN)");
    }
};
const postWhatsAppMessage = async (body) => {
    ensureConfigured();
    const url = `${getGraphBaseUrl()}/${config_1.config.whatsappPhoneNumberId}/messages`;
    const response = await fetch(url, {
        method: "POST",
        headers: {
            Authorization: `Bearer ${config_1.config.whatsappAccessToken}`,
            "Content-Type": "application/json",
        },
        body: JSON.stringify({
            messaging_product: "whatsapp",
            ...body,
        }),
    });
    if (!response.ok) {
        const errText = await response.text().catch(() => "");
        throw new Error(`Meta Graph API error (${response.status}): ${errText.slice(0, 300)}`);
    }
};
exports.whatsappChannel = {
    sendText: async (to, body) => {
        await postWhatsAppMessage({
            recipient_type: "individual",
            to,
            type: "text",
            text: {
                preview_url: false,
                body: body.slice(0, 4096),
            },
        });
    },
    sendConfirmationButtons: async (to, body) => {
        let interactiveBody = body;
        if (body.length > INTERACTIVE_BODY_LIMIT) {
            await exports.whatsappChannel.sendText(to, body);
            interactiveBody =
                "¿Confirmás que registre estas operaciones? También podés responderme con texto o audio si querés corregir algo.";
        }
        await postWhatsAppMessage({
            recipient_type: "individual",
            to,
            type: "interactive",
            interactive: {
                type: "button",
                body: {
                    text: interactiveBody.slice(0, INTERACTIVE_BODY_LIMIT),
                },
                action: {
                    buttons: [
                        {
                            type: "reply",
                            reply: { id: exports.CONFIRM_BUTTON_ID, title: "Confirmar" },
                        },
                        {
                            type: "reply",
                            reply: { id: exports.CANCEL_BUTTON_ID, title: "Cancelar" },
                        },
                    ],
                },
            },
        });
    },
    downloadMedia: async (mediaId) => {
        ensureConfigured();
        const metaRes = await fetch(`${getGraphBaseUrl()}/${mediaId}`, {
            headers: {
                Authorization: `Bearer ${config_1.config.whatsappAccessToken}`,
            },
        });
        if (!metaRes.ok) {
            throw new Error(`No se pudo obtener metadatos del audio (${metaRes.status})`);
        }
        const metaJson = (await metaRes.json());
        if (!metaJson.url) {
            throw new Error("Meta no devolvió URL de descarga para el audio");
        }
        if (metaJson.file_size && metaJson.file_size > MAX_AUDIO_BYTES) {
            throw new Error("El audio supera el tamaño máximo permitido (10 MB)");
        }
        const mediaRes = await fetch(metaJson.url, {
            headers: {
                Authorization: `Bearer ${config_1.config.whatsappAccessToken}`,
            },
        });
        if (!mediaRes.ok) {
            throw new Error(`No se pudo descargar el audio (${mediaRes.status})`);
        }
        const arrayBuf = await mediaRes.arrayBuffer();
        if (arrayBuf.byteLength > MAX_AUDIO_BYTES) {
            throw new Error("El audio supera el tamaño máximo permitido (10 MB)");
        }
        const mimeType = (metaJson.mime_type || mediaRes.headers.get("content-type") || "audio/ogg")
            .split(";")[0]
            .trim()
            .toLowerCase();
        return {
            buffer: Buffer.from(arrayBuf),
            mimeType: mimeType || "audio/ogg",
        };
    },
    markAsRead: async (wamid) => {
        try {
            await postWhatsAppMessage({
                status: "read",
                message_id: wamid,
            });
        }
        catch {
            // Non-critical UX hint; never fail message handling on read receipt errors
        }
    },
};
