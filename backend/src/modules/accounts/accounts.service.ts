import { db } from "../../core/db/db";
import { accounts } from "./accounts.schema";
import { AppError } from "../../core/utils/AppError";
import { Account, CreateAccountInput, NewAccount, UpdateAccountInput } from "./accounts.types";
import { and, asc, eq, sql } from "drizzle-orm";
import crypto from "crypto";

export const accountService = {
  getAllAccounts: async (userID: string): Promise<Account[]> => {
    const allAccounts = await db
      .select()
      .from(accounts)
      .where(eq(accounts.userID, userID))
      .orderBy(asc(accounts.name))
      .all();
    if (!allAccounts) {
      throw new AppError("No se encontraron cuentas", 404, "ACCOUNTS_NOT_FOUND");
    }
    return allAccounts;
  },

  getAccountById: async (id: string, userID: string): Promise<Account> => {
    const account = await db.select().from(accounts).where(and(eq(accounts.id, id), eq(accounts.userID, userID))).get();
    if (!account) {
      throw new AppError("Cuenta no encontrada", 404, "ACCOUNT_NOT_FOUND");
    }
    return account;
  },

  createAccount: async (data: CreateAccountInput & { userID: string }): Promise<NewAccount> => {
    const typeStr = (data.type || "").toLowerCase();
    const tagStr = (data.tag || "").toLowerCase();
    const isCreditCard =
      typeStr.includes("crédito") ||
      typeStr.includes("credito") ||
      typeStr.includes("credit") ||
      tagStr.includes("crédito") ||
      tagStr.includes("credito") ||
      tagStr.includes("credit");

    const finalAmount = isCreditCard ? 0 : (data.amount ?? 0);

    const newAccount = await db.insert(accounts).values({
      ...data,
      amount: finalAmount,
      userID: data.userID,
      id: crypto.randomUUID(),
      status: "Active",
      createdAt: sql`datetime('now', '-3 hours')`,
      updatedAt: sql`datetime('now', '-3 hours')`,
    }).returning().get();

    if (!newAccount) {
      throw new AppError("No se pudo crear la cuenta", 500, "ACCOUNT_CREATION_FAILED");
    }

    return newAccount;
  },

  updateAccount: async (id: string, userID: string, data: UpdateAccountInput): Promise<Account> => {
    const existing = await accountService.getAccountById(id, userID);

    const allowedData: any = { ...data };

    // Bloquear la edición manual de saldo ÚNICAMENTE si la cuenta es de tipo "Tarjeta de Crédito"
    const currentType = (data.type || existing.type || "").toLowerCase();
    const currentTag = (data.tag || existing.tag || "").toLowerCase();
    const isCreditCard =
      currentType.includes("crédito") ||
      currentType.includes("credito") ||
      currentType.includes("credit") ||
      currentTag.includes("crédito") ||
      currentTag.includes("credito") ||
      currentTag.includes("credit");

    if (isCreditCard) {
      delete allowedData.amount;
    }

    const updatedAccount = await db
      .update(accounts)
      .set({
        ...allowedData,
        updatedAt: sql`datetime('now', '-3 hours')`,
      })
      .where(and(eq(accounts.id, id), eq(accounts.userID, userID)))
      .returning()
      .get();

    if (!updatedAccount) {
      throw new AppError("No se pudo actualizar la cuenta", 500, "ACCOUNT_UPDATE_FAILED");
    }

    return updatedAccount;
  },

  deactivateAccount: async (id: string, userID: string): Promise<Account> => {
    const deactivatedAccount = await db
      .update(accounts)
      .set({
        status: "Inactive",
        updatedAt: sql`datetime('now', '-3 hours')`,
      })
      .where(and(eq(accounts.id, id), eq(accounts.userID, userID)))
      .returning()
      .get();

    if (!deactivatedAccount) {
      throw new AppError("No se pudo desactivar la cuenta", 500, "ACCOUNT_DEACTIVATION_FAILED");
    }

    return deactivatedAccount;
  },

  deleteAccount: async (id: string, userID: string): Promise<void> => {
    const deletedAccount = await db
      .delete(accounts)
      .where(and(eq(accounts.id, id), eq(accounts.userID, userID)))
      .returning()
      .get();
    if (!deletedAccount) {
      throw new AppError("No se pudo eliminar la cuenta", 500, "ACCOUNT_DELETION_FAILED");
    }
  },
};

