"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.botProcessedMessages = exports.botSessions = exports.whatsappLinkCodes = exports.whatsappLinks = void 0;
const sqlite_core_1 = require("drizzle-orm/sqlite-core");
const drizzle_orm_1 = require("drizzle-orm");
const users_schema_1 = require("../users/users.schema");
exports.whatsappLinks = (0, sqlite_core_1.sqliteTable)("WhatsAppLinks", {
    id: (0, sqlite_core_1.text)("id").primaryKey(),
    userID: (0, sqlite_core_1.text)("id_user")
        .notNull()
        .unique()
        .references(() => users_schema_1.users.id, { onDelete: "cascade" }),
    phoneNumber: (0, sqlite_core_1.text)("phone_number").notNull().unique(),
    displayName: (0, sqlite_core_1.text)("display_name"),
    linkedAt: (0, sqlite_core_1.text)("linked_at")
        .notNull()
        .default((0, drizzle_orm_1.sql) `datetime('now', '-3 hours')`),
    updatedAt: (0, sqlite_core_1.text)("updated_at")
        .notNull()
        .default((0, drizzle_orm_1.sql) `datetime('now', '-3 hours')`)
        .$onUpdate(() => (0, drizzle_orm_1.sql) `datetime('now', '-3 hours')`),
});
exports.whatsappLinkCodes = (0, sqlite_core_1.sqliteTable)("WhatsAppLinkCodes", {
    code: (0, sqlite_core_1.text)("code").primaryKey(),
    userID: (0, sqlite_core_1.text)("id_user")
        .notNull()
        .references(() => users_schema_1.users.id, { onDelete: "cascade" }),
    expiresAt: (0, sqlite_core_1.text)("expires_at").notNull(),
    usedAt: (0, sqlite_core_1.text)("used_at"),
    createdAt: (0, sqlite_core_1.text)("created_at")
        .notNull()
        .default((0, drizzle_orm_1.sql) `datetime('now', '-3 hours')`),
});
exports.botSessions = (0, sqlite_core_1.sqliteTable)("BotSessions", {
    phoneNumber: (0, sqlite_core_1.text)("phone_number").primaryKey(),
    userID: (0, sqlite_core_1.text)("id_user")
        .notNull()
        .references(() => users_schema_1.users.id, { onDelete: "cascade" }),
    state: (0, sqlite_core_1.text)("state", { enum: ["collecting", "awaiting_confirmation"] }).notNull(),
    draftJson: (0, sqlite_core_1.text)("draft_json").notNull(),
    historyJson: (0, sqlite_core_1.text)("history_json").notNull().default("[]"),
    expiresAt: (0, sqlite_core_1.text)("expires_at").notNull(),
    updatedAt: (0, sqlite_core_1.text)("updated_at")
        .notNull()
        .default((0, drizzle_orm_1.sql) `datetime('now', '-3 hours')`)
        .$onUpdate(() => (0, drizzle_orm_1.sql) `datetime('now', '-3 hours')`),
});
exports.botProcessedMessages = (0, sqlite_core_1.sqliteTable)("BotProcessedMessages", {
    wamid: (0, sqlite_core_1.text)("wamid").primaryKey(),
    phoneNumber: (0, sqlite_core_1.text)("phone_number").notNull(),
    processedAt: (0, sqlite_core_1.text)("processed_at")
        .notNull()
        .default((0, drizzle_orm_1.sql) `datetime('now', '-3 hours')`),
});
