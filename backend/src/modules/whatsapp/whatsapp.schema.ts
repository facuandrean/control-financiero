import { sqliteTable, text } from "drizzle-orm/sqlite-core";
import { sql } from "drizzle-orm";
import { users } from "../users/users.schema";

export const whatsappLinks = sqliteTable("WhatsAppLinks", {
  id: text("id").primaryKey(),
  userID: text("id_user")
    .notNull()
    .unique()
    .references(() => users.id, { onDelete: "cascade" }),
  phoneNumber: text("phone_number").notNull().unique(),
  displayName: text("display_name"),
  linkedAt: text("linked_at")
    .notNull()
    .default(sql`datetime('now', '-3 hours')`),
  updatedAt: text("updated_at")
    .notNull()
    .default(sql`datetime('now', '-3 hours')`)
    .$onUpdate(() => sql`datetime('now', '-3 hours')`),
});

export const whatsappLinkCodes = sqliteTable("WhatsAppLinkCodes", {
  code: text("code").primaryKey(),
  userID: text("id_user")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  expiresAt: text("expires_at").notNull(),
  usedAt: text("used_at"),
  createdAt: text("created_at")
    .notNull()
    .default(sql`datetime('now', '-3 hours')`),
});

export const botSessions = sqliteTable("BotSessions", {
  phoneNumber: text("phone_number").primaryKey(),
  userID: text("id_user")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  state: text("state", { enum: ["collecting", "awaiting_confirmation"] }).notNull(),
  draftJson: text("draft_json").notNull(),
  historyJson: text("history_json").notNull().default("[]"),
  expiresAt: text("expires_at").notNull(),
  updatedAt: text("updated_at")
    .notNull()
    .default(sql`datetime('now', '-3 hours')`)
    .$onUpdate(() => sql`datetime('now', '-3 hours')`),
});

export const botProcessedMessages = sqliteTable("BotProcessedMessages", {
  wamid: text("wamid").primaryKey(),
  phoneNumber: text("phone_number").notNull(),
  processedAt: text("processed_at")
    .notNull()
    .default(sql`datetime('now', '-3 hours')`),
});
