import crypto from "node:crypto";
import type { IncomingWhatsAppMessage } from "./whatsapp.types";

/**
 * Verifies Meta's `X-Hub-Signature-256` HMAC over the exact raw request body bytes.
 * Fails closed whenever appSecret, signatureHeader, or hex format is missing/invalid.
 */
export const verifyMetaSignature = (
  rawBody: Buffer | string | undefined,
  signatureHeader: string | undefined,
  appSecret: string | undefined
): boolean => {
  if (!rawBody || !signatureHeader || !appSecret) return false;
  if (!signatureHeader.startsWith("sha256=")) return false;

  const providedHex = signatureHeader.slice("sha256=".length).trim();
  if (!/^[a-fA-F0-9]{64}$/.test(providedHex)) return false;

  const expectedHex = crypto
    .createHmac("sha256", appSecret)
    .update(rawBody)
    .digest("hex");

  const providedBuf = Buffer.from(providedHex, "hex");
  const expectedBuf = Buffer.from(expectedHex, "hex");
  if (providedBuf.length !== expectedBuf.length) return false;

  return crypto.timingSafeEqual(providedBuf, expectedBuf);
};

/** Normalizes any phone string to digits only (E.164 without '+'). */
export const normalizePhoneNumber = (raw: string): string => raw.replace(/\D/g, "");

/** Generates a cryptographically secure 6-digit numeric linking code. */
export const generateLinkCode = (): string =>
  String(crypto.randomInt(100000, 1000000));

const sanitizeMimeType = (raw?: string): string => {
  if (!raw) return "audio/ogg";
  return raw.split(";")[0].trim().toLowerCase() || "audio/ogg";
};

/**
 * Extracts normalized text, audio, and interactive button replies from a Meta
 * WhatsApp Cloud API webhook payload, ignoring status updates and unsupported types.
 */
export const extractIncomingWhatsAppMessages = (
  payload: unknown
): IncomingWhatsAppMessage[] => {
  if (!payload || typeof payload !== "object") return [];
  const root = payload as Record<string, unknown>;
  if (root.object !== "whatsapp_business_account" || !Array.isArray(root.entry)) {
    return [];
  }

  const results: IncomingWhatsAppMessage[] = [];

  for (const entry of root.entry) {
    const changes = (entry as { changes?: unknown[] })?.changes;
    if (!Array.isArray(changes)) continue;

    for (const change of changes) {
      const value = (change as { value?: Record<string, unknown> })?.value;
      if (!value || !Array.isArray(value.messages)) continue;

      const contactsMap = new Map<string, string>();
      if (Array.isArray(value.contacts)) {
        for (const c of value.contacts as Array<{
          wa_id?: string;
          profile?: { name?: string };
        }>) {
          if (c?.wa_id && c?.profile?.name) {
            contactsMap.set(normalizePhoneNumber(c.wa_id), c.profile.name);
          }
        }
      }

      for (const msg of value.messages as Array<Record<string, unknown>>) {
        const wamid = typeof msg.id === "string" ? msg.id : "";
        const rawFrom = typeof msg.from === "string" ? msg.from : "";
        const from = normalizePhoneNumber(rawFrom);
        if (!wamid || !from) continue;

        const profileName = contactsMap.get(from);
        const msgType = msg.type;

        if (msgType === "text") {
          const textBody = (msg.text as { body?: string } | undefined)?.body;
          if (typeof textBody === "string" && textBody.trim()) {
            results.push({
              wamid,
              from,
              profileName,
              kind: "text",
              text: textBody.trim(),
            });
          }
        } else if (msgType === "audio") {
          const audio = msg.audio as { id?: string; mime_type?: string } | undefined;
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
        } else if (msgType === "interactive") {
          const interactive = msg.interactive as
            | {
                type?: string;
                button_reply?: { id?: string; title?: string };
              }
            | undefined;
          if (
            interactive?.type === "button_reply" &&
            interactive.button_reply?.id
          ) {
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
