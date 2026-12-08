-- ============================================================================
-- WhatsApp AI Bot (Phase 1) — Turso / SQLite DDL Migration
-- Run these statements in Turso before testing live WhatsApp webhooks.
-- ============================================================================

CREATE TABLE IF NOT EXISTS WhatsAppLinks (
  id TEXT PRIMARY KEY NOT NULL,
  id_user TEXT NOT NULL UNIQUE REFERENCES Users(id) ON DELETE CASCADE,
  phone_number TEXT NOT NULL UNIQUE,
  display_name TEXT,
  linked_at TEXT NOT NULL DEFAULT (datetime('now', '-3 hours')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now', '-3 hours'))
);

CREATE TABLE IF NOT EXISTS WhatsAppLinkCodes (
  code TEXT PRIMARY KEY NOT NULL,
  id_user TEXT NOT NULL REFERENCES Users(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL,
  used_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now', '-3 hours'))
);

CREATE INDEX IF NOT EXISTS idx_whatsapp_link_codes_user
  ON WhatsAppLinkCodes(id_user);

CREATE TABLE IF NOT EXISTS BotSessions (
  phone_number TEXT PRIMARY KEY NOT NULL,
  id_user TEXT NOT NULL REFERENCES Users(id) ON DELETE CASCADE,
  state TEXT NOT NULL,
  draft_json TEXT NOT NULL,
  history_json TEXT NOT NULL DEFAULT '[]',
  expires_at TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now', '-3 hours'))
);

CREATE TABLE IF NOT EXISTS BotProcessedMessages (
  wamid TEXT PRIMARY KEY NOT NULL,
  phone_number TEXT NOT NULL,
  processed_at TEXT NOT NULL DEFAULT (datetime('now', '-3 hours'))
);

-- ============================================================================
-- Required Environment Variables (backend/.env and Vercel Project Settings):
--
-- GEMINI_API_KEY=<from Google AI Studio>
-- GEMINI_MODEL=gemini-3.5-flash-lite                  (optional, default)
-- WHATSAPP_PHONE_NUMBER_ID=<from Meta WhatsApp API Setup>
-- WHATSAPP_ACCESS_TOKEN=<Permanent or System User token from Meta>
-- WHATSAPP_APP_SECRET=<Meta App Secret for X-Hub-Signature-256 HMAC>
-- WHATSAPP_VERIFY_TOKEN=<any random string you set in Meta Webhook config>
-- WHATSAPP_BOT_PHONE_DISPLAY=<bot phone digits e.g. 15551234567 for wa.me link>
-- WHATSAPP_GRAPH_VERSION=v22.0                        (optional, default)
-- ============================================================================
