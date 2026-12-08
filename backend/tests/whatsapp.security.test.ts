import { describe, it } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import {
  verifyMetaSignature,
  normalizePhoneNumber,
  generateLinkCode,
  extractIncomingWhatsAppMessages,
} from "../src/modules/whatsapp/whatsapp.security.ts";

describe("whatsapp.security", () => {
  const secret = "test_app_secret_123";
  const payload = Buffer.from(
    JSON.stringify({ object: "whatsapp_business_account", entry: [] }),
    "utf8"
  );
  const validSig =
    "sha256=" + crypto.createHmac("sha256", secret).update(payload).digest("hex");

  it("accepts a valid X-Hub-Signature-256 HMAC", () => {
    assert.equal(verifyMetaSignature(payload, validSig, secret), true);
  });

  it("rejects tampered payload", () => {
    const tampered = Buffer.from(JSON.stringify({ object: "tampered" }), "utf8");
    assert.equal(verifyMetaSignature(tampered, validSig, secret), false);
  });

  it("fails closed on missing secret, missing header, or bad prefix", () => {
    assert.equal(verifyMetaSignature(payload, validSig, ""), false);
    assert.equal(verifyMetaSignature(payload, validSig, undefined), false);
    assert.equal(verifyMetaSignature(payload, undefined, secret), false);
    assert.equal(verifyMetaSignature(payload, "sha1=deadbeef", secret), false);
    assert.equal(verifyMetaSignature(payload, "sha256=not_valid_hex", secret), false);
  });

  it("normalizes phone numbers to digits only", () => {
    assert.equal(normalizePhoneNumber("+54 9 11 2345-6789"), "5491123456789");
    assert.equal(normalizePhoneNumber(" 5493511234567 "), "5493511234567");
  });

  it("generates a 6-digit numeric link code", () => {
    const code = generateLinkCode();
    assert.match(code, /^\d{6}$/);
  });

  it("extracts text, audio, and interactive button replies from Meta webhook payload", () => {
    const webhookBody = {
      object: "whatsapp_business_account",
      entry: [
        {
          changes: [
            {
              value: {
                contacts: [{ wa_id: "5491122334455", profile: { name: "Facundo" } }],
                messages: [
                  {
                    id: "wamid.1",
                    from: "5491122334455",
                    timestamp: "1733600000",
                    type: "text",
                    text: { body: "Gaste 15000 en super" },
                  },
                  {
                    id: "wamid.2",
                    from: "5491122334455",
                    timestamp: "1733600001",
                    type: "audio",
                    audio: { id: "media_123", mime_type: "audio/ogg; codecs=opus" },
                  },
                  {
                    id: "wamid.3",
                    from: "5491122334455",
                    timestamp: "1733600002",
                    type: "interactive",
                    interactive: {
                      type: "button_reply",
                      button_reply: { id: "btn_confirm", title: "Confirmar" },
                    },
                  },
                ],
              },
            },
          ],
        },
      ],
    };

    const parsed = extractIncomingWhatsAppMessages(webhookBody);
    assert.equal(parsed.length, 3);
    assert.deepEqual(parsed[0], {
      wamid: "wamid.1",
      from: "5491122334455",
      profileName: "Facundo",
      kind: "text",
      text: "Gaste 15000 en super",
    });
    assert.deepEqual(parsed[1], {
      wamid: "wamid.2",
      from: "5491122334455",
      profileName: "Facundo",
      kind: "audio",
      mediaId: "media_123",
      mimeType: "audio/ogg",
    });
    assert.deepEqual(parsed[2], {
      wamid: "wamid.3",
      from: "5491122334455",
      profileName: "Facundo",
      kind: "button",
      buttonId: "btn_confirm",
      buttonTitle: "Confirmar",
    });
  });
});
