import { db } from "../../core/db/db";
import { transactions } from "./transactions.schema";
import { accounts } from "../accounts/accounts.schema";
import { categories } from "../categories/categories.schema";
import { entities } from "../entities/entities.schema";
import { debts, debtMovements, debtInstallments } from "../debts/debts.schema";
import { AppError } from "../../core/utils/AppError";
import {
  CreateTransactionInput,
  TransactionWithDetails,
  UpdateTransactionInput,
  TransactionFilters,
  NewTransaction,
} from "./transactions.types";
import { and, desc, eq, inArray, like, or, sql, aliasedTable } from "drizzle-orm";
import crypto from "crypto";
import { accountService } from "../accounts/accounts.service";
import { categoryService } from "../categories/categories.service";
import { entityService } from "../entities/entities.service";

const getArgentinaTodayDate = (): string => {
  const nowUtc3 = new Date(Date.now() - 3 * 60 * 60 * 1000);
  return nowUtc3.toISOString().split("T")[0];
};

const normalizeExtraFee = (rawFee?: number): number => {
  const fee = rawFee ?? 0;
  if (!Number.isInteger(fee) || fee < 0) {
    throw new AppError(
      "El monto de mantenimiento/impuestos debe ser un número entero mayor o igual a 0",
      400,
      "INVALID_EXTRA_FEE"
    );
  }
  return fee;
};

const toAccounts = aliasedTable(accounts, "to_accounts");
const payingAccounts = aliasedTable(accounts, "paying_accounts");

const isCreditCard = (accountType?: string | null, accountTag?: string | null): boolean => {
  if (accountType === "Credit Card") return true;
  if (
    accountTag &&
    (accountTag.toLowerCase().includes("crédito") ||
      accountTag.toLowerCase().includes("credito") ||
      accountTag.toLowerCase().includes("credit"))
  ) {
    return true;
  }
  if (!accountType) return false;
  const lower = accountType.toLowerCase();
  return lower.includes("crédito") || lower.includes("credito") || lower.includes("credit");
};

const addMonthsToDate = (baseDateStr: string, monthsToAdd: number): string => {
  if (monthsToAdd === 0) {
    return baseDateStr.split("T")[0];
  }

  const [yearStr, monthStr, dayStr] = baseDateStr.split("T")[0].split("-");
  const year = parseInt(yearStr, 10);
  const month = parseInt(monthStr, 10) - 1; // 0-indexed
  const day = parseInt(dayStr, 10);

  const targetDate = new Date(year, month + monthsToAdd, day);
  const expectedMonth = (((month + monthsToAdd) % 12) + 12) % 12;

  if (targetDate.getMonth() !== expectedMonth) {
    // Si hubo desborde de fin de mes (ej: 31 de marzo + 1 mes -> día 0 de mayo es 30 de abril)
    const adjustedDate = new Date(year, month + monthsToAdd + 1, 0);
    const y = adjustedDate.getFullYear();
    const m = String(adjustedDate.getMonth() + 1).padStart(2, "0");
    const d = String(adjustedDate.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }

  const y = targetDate.getFullYear();
  const m = String(targetDate.getMonth() + 1).padStart(2, "0");
  const d = String(targetDate.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
};

const getTodayDateStr = (): string => {
  const now = new Date();
  const utc = now.getTime() + now.getTimezoneOffset() * 60000;
  const argDate = new Date(utc - 3 * 3600000);
  const y = argDate.getFullYear();
  const m = String(argDate.getMonth() + 1).padStart(2, "0");
  const d = String(argDate.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
};

const cleanupLinkedDebtMovement = async (
  tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
  linked: typeof debtMovements.$inferSelect
): Promise<void> => {
  if (linked.type === "PAYMENT") {
    await tx
      .update(debtInstallments)
      .set({
        status: "pending",
        paymentMovementID: null,
        updatedAt: sql`datetime('now', '-3 hours')`,
      })
      .where(eq(debtInstallments.paymentMovementID, linked.id));
  } else if (linked.type === "CHARGE") {
    const linkedInstallments = await tx
      .select()
      .from(debtInstallments)
      .where(eq(debtInstallments.chargeMovementID, linked.id))
      .all();

    for (const inst of linkedInstallments) {
      if (inst.paymentMovementID) {
        const payMovement = await tx
          .select()
          .from(debtMovements)
          .where(eq(debtMovements.id, inst.paymentMovementID))
          .get();

        if (payMovement) {
          if (payMovement.transactionID) {
            const payTx = await tx
              .select()
              .from(transactions)
              .where(eq(transactions.id, payMovement.transactionID))
              .get();

            if (payTx) {
              const payAcc = await tx
                .select()
                .from(accounts)
                .where(eq(accounts.id, payTx.accountID))
                .get();

              if (payAcc) {
                const isCard = isCreditCard(payAcc.type, payAcc.tag);
                const restoredBalance = isCard
                  ? payTx.type === "Expense"
                    ? (payAcc.amount ?? 0) - payTx.amount
                    : (payAcc.amount ?? 0) + payTx.amount
                  : payTx.type === "Expense"
                    ? (payAcc.amount ?? 0) + payTx.amount
                    : (payAcc.amount ?? 0) - payTx.amount;

                await tx
                  .update(accounts)
                  .set({
                    amount: restoredBalance,
                    updatedAt: sql`datetime('now', '-3 hours')`,
                  })
                  .where(eq(accounts.id, payAcc.id));
              }

              await tx.delete(transactions).where(eq(transactions.id, payTx.id));
            }
          }

          await tx.delete(debtMovements).where(eq(debtMovements.id, payMovement.id));
        }
      }
    }

    if (linkedInstallments.length > 0) {
      await tx
        .delete(debtInstallments)
        .where(eq(debtInstallments.chargeMovementID, linked.id));
    }
  }
};

export const transactionService = {
  getAllTransactions: async (
    userID: string,
    filters?: TransactionFilters
  ): Promise<TransactionWithDetails[]> => {
    const conditions = [eq(transactions.userID, userID)];

    if (filters?.accountID) {
      conditions.push(
        or(
          eq(transactions.accountID, filters.accountID),
          eq(transactions.toAccountID, filters.accountID),
          eq(transactions.payingAccountID, filters.accountID)
        )!
      );
    }

    if (filters?.type) {
      conditions.push(eq(transactions.type, filters.type));
    }

    if (filters?.year && filters?.month) {
      const formattedMonth = String(filters.month).padStart(2, "0");
      conditions.push(
        like(transactions.date, `${filters.year}-${formattedMonth}%`)
      );
    } else if (filters?.year) {
      conditions.push(like(transactions.date, `${filters.year}-%`));
    }

    const page = filters?.page ? Math.max(1, Number(filters.page)) : undefined;
    const pageSize = filters?.pageSize ? Math.max(1, Number(filters.pageSize)) : undefined;

    const baseQuery = db
      .select({
        transaction: transactions,
        account: accounts,
        toAccount: toAccounts,
        payingAccount: payingAccounts,
        category: categories,
        entity: entities,
      })
      .from(transactions)
      .leftJoin(accounts, eq(transactions.accountID, accounts.id))
      .leftJoin(toAccounts, eq(transactions.toAccountID, toAccounts.id))
      .leftJoin(payingAccounts, eq(transactions.payingAccountID, payingAccounts.id))
      .leftJoin(categories, eq(transactions.categoryID, categories.id))
      .leftJoin(entities, eq(transactions.entityID, entities.id))
      .where(and(...conditions))
      .orderBy(desc(transactions.date), desc(transactions.createdAt));

    let rows;
    if (page && pageSize) {
      rows = await baseQuery.limit(pageSize).offset((page - 1) * pageSize).all();
    } else if (pageSize) {
      rows = await baseQuery.limit(pageSize).all();
    } else {
      rows = await baseQuery.all();
    }

    return rows.map((r) => ({
      ...r.transaction,
      account: r.account?.id ? r.account : null,
      toAccount: r.toAccount?.id ? r.toAccount : null,
      payingAccount: r.payingAccount?.id ? r.payingAccount : null,
      category: r.category?.id ? r.category : null,
      entity: r.entity?.id ? r.entity : null,
    }));
  },

  getTransactionById: async (
    id: string,
    userID: string
  ): Promise<TransactionWithDetails> => {
    const row = await db
      .select({
        transaction: transactions,
        account: accounts,
        toAccount: toAccounts,
        payingAccount: payingAccounts,
        category: categories,
        entity: entities,
      })
      .from(transactions)
      .leftJoin(accounts, eq(transactions.accountID, accounts.id))
      .leftJoin(toAccounts, eq(transactions.toAccountID, toAccounts.id))
      .leftJoin(payingAccounts, eq(transactions.payingAccountID, payingAccounts.id))
      .leftJoin(categories, eq(transactions.categoryID, categories.id))
      .leftJoin(entities, eq(transactions.entityID, entities.id))
      .where(and(eq(transactions.id, id), eq(transactions.userID, userID)))
      .get();

    if (!row) {
      throw new AppError("Transacción no encontrada", 404, "TRANSACTION_NOT_FOUND");
    }

    return {
      ...row.transaction,
      account: row.account?.id ? row.account : null,
      toAccount: row.toAccount?.id ? row.toAccount : null,
      payingAccount: row.payingAccount?.id ? row.payingAccount : null,
      category: row.category?.id ? row.category : null,
      entity: row.entity?.id ? row.entity : null,
    };
  },

  createTransaction: async (
    data: CreateTransactionInput & { userID: string }
  ): Promise<TransactionWithDetails> => {
    // 1. Validar cuenta origen
    const sourceAccount = await accountService.getAccountById(
      data.accountID,
      data.userID
    );

    if (sourceAccount.status === "Inactive") {
      throw new AppError("No se pueden registrar transacciones con una cuenta inactiva", 400, "INACTIVE_ACCOUNT");
    }

    let destinationAccount: any = null;
    if (data.type === "Transfer") {
      if (!data.toAccountID) {
        throw new AppError(
          "La cuenta destino es obligatoria para transferencias",
          400,
          "DESTINATION_ACCOUNT_REQUIRED"
        );
      }
      if (data.toAccountID === data.accountID) {
        throw new AppError(
          "La cuenta destino no puede ser la misma que la cuenta origen",
          400,
          "SAME_SOURCE_DESTINATION"
        );
      }
      destinationAccount = await accountService.getAccountById(
        data.toAccountID,
        data.userID
      );

      if (destinationAccount.status === "Inactive") {
        throw new AppError("No se pueden realizar transferencias a una cuenta inactiva", 400, "INACTIVE_ACCOUNT");
      }
    }

    const finalCategoryID =
      data.type === "Transfer"
        ? null
        : data.categoryID && data.categoryID.trim() !== ""
        ? data.categoryID
        : null;

    const finalEntityID =
      data.type === "Transfer"
        ? null
        : data.entityID && data.entityID.trim() !== ""
        ? data.entityID
        : null;

    // 2. Validar categoría y entidad opcionales
    if (finalCategoryID) {
      const cat = await categoryService.getCategoryById(finalCategoryID, data.userID);
      if (cat.status === "Inactive") {
        throw new AppError("No se pueden registrar transacciones con una categoría inactiva", 400, "INACTIVE_CATEGORY");
      }
    }
    if (finalEntityID) {
      const ent = await entityService.getEntityById(finalEntityID, data.userID);
      if (ent.status === "Inactive") {
        throw new AppError("No se pueden registrar transacciones con una entidad inactiva", 400, "INACTIVE_ENTITY");
      }
    }

    // 3. Validar saldo disponible para Expense o Transfer (a menos que sea Tarjeta de Crédito)
    if (data.type === "Expense" || data.type === "Transfer") {
      const sourceBalance = sourceAccount.amount ?? 0;
      if (!isCreditCard(sourceAccount.type, sourceAccount.tag) && data.amount > sourceBalance) {
        throw new AppError(
          "Saldo insuficiente en la cuenta origen",
          400,
          "INSUFFICIENT_FUNDS"
        );
      }
    }

    const installmentsCount = data.installments ?? 1;

    // Manejo de compras en cuotas con Tarjeta de Crédito
    if (installmentsCount > 1) {
      if (!isCreditCard(sourceAccount.type, sourceAccount.tag)) {
        throw new AppError(
          "Solo se pueden registrar cuotas con tarjetas de crédito",
          400,
          "CREDIT_CARD_REQUIRED"
        );
      }

      if (data.type !== "Expense") {
        throw new AppError(
          "Las cuotas solo aplican para transacciones de tipo Egreso",
          400,
          "EXPENSE_REQUIRED_FOR_INSTALLMENTS"
        );
      }

      const installmentAmount = Math.floor(data.amount / installmentsCount);
      const remainder = data.amount - installmentAmount * installmentsCount;

      const transactionsToInsert: NewTransaction[] = [];
      const firstTransactionId = crypto.randomUUID();
      const installmentGroupId = crypto.randomUUID();

      for (let i = 1; i <= installmentsCount; i++) {
        const currentId = i === 1 ? firstTransactionId : crypto.randomUUID();
        const currentAmount =
          i === 1 ? installmentAmount + remainder : installmentAmount;
        const currentDate = addMonthsToDate(data.date, i - 1);
        const currentDescription = `${data.description} (Cuota ${i}/${installmentsCount})`;

        transactionsToInsert.push({
          id: currentId,
          installmentGroupId,
          userID: data.userID,
          type: data.type,
          amount: currentAmount,
          accountID: data.accountID,
          toAccountID: null,
          categoryID: finalCategoryID,
          entityID: finalEntityID,
          date: currentDate,
          description: currentDescription,
          status: "pending",
          createdAt: sql`datetime('now', '-3 hours')` as unknown as string,
          updatedAt: sql`datetime('now', '-3 hours')` as unknown as string,
        });
      }

      await db.transaction(async (tx) => {
        // En tarjetas de crédito, la deuda aumenta con el monto total de la compra
        const isCard = isCreditCard(sourceAccount.type, sourceAccount.tag);
        const newBalance = isCard
          ? (sourceAccount.amount ?? 0) + data.amount
          : (sourceAccount.amount ?? 0) - data.amount;

        await tx
          .update(accounts)
          .set({ amount: newBalance, updatedAt: sql`datetime('now', '-3 hours')` })
          .where(eq(accounts.id, sourceAccount.id));

        // Bulk insert de todas las cuotas generadas
        await tx.insert(transactions).values(transactionsToInsert);
      });

      return await transactionService.getTransactionById(
        firstTransactionId,
        data.userID
      );
    }

    const transactionId = crypto.randomUUID();

    // 4. Ejecutar cambios en BD de forma atómica
    await db.transaction(async (tx) => {
      // Actualizar saldos de las cuentas
      const isCard = isCreditCard(sourceAccount.type, sourceAccount.tag);
      if (data.type === "Income") {
        const newBalance = isCard
          ? (sourceAccount.amount ?? 0) - data.amount
          : (sourceAccount.amount ?? 0) + data.amount;
        await tx
          .update(accounts)
          .set({ amount: newBalance, updatedAt: sql`datetime('now', '-3 hours')` })
          .where(eq(accounts.id, sourceAccount.id));
      } else if (data.type === "Expense") {
        const newBalance = isCard
          ? (sourceAccount.amount ?? 0) + data.amount
          : (sourceAccount.amount ?? 0) - data.amount;
        await tx
          .update(accounts)
          .set({ amount: newBalance, updatedAt: sql`datetime('now', '-3 hours')` })
          .where(eq(accounts.id, sourceAccount.id));
      } else if (data.type === "Transfer") {
        const isDestCard = destinationAccount ? isCreditCard(destinationAccount.type, destinationAccount.tag) : false;
        const newSourceBalance = isCard
          ? (sourceAccount.amount ?? 0) + data.amount
          : (sourceAccount.amount ?? 0) - data.amount;
        const newDestBalance = isDestCard
          ? (destinationAccount.amount ?? 0) - data.amount
          : (destinationAccount.amount ?? 0) + data.amount;

        await tx
          .update(accounts)
          .set({ amount: newSourceBalance, updatedAt: sql`datetime('now', '-3 hours')` })
          .where(eq(accounts.id, sourceAccount.id));

        await tx
          .update(accounts)
          .set({ amount: newDestBalance, updatedAt: sql`datetime('now', '-3 hours')` })
          .where(eq(accounts.id, destinationAccount.id));
      }

      // Insertar transacción
      // Las compras en 1 pago con tarjeta de crédito también nacen como "pending"
      // para aparecer en cuotas/resumen pendiente del mes de vencimiento y poder pagarse.
      const finalStatus =
        isCard && data.type === "Expense" ? "pending" : data.status || "completed";

      await tx.insert(transactions).values({
        id: transactionId,
        userID: data.userID,
        type: data.type,
        amount: data.amount,
        accountID: data.accountID,
        toAccountID: data.type === "Transfer" ? data.toAccountID : null,
        categoryID: finalCategoryID,
        entityID: finalEntityID,
        date: data.date,
        description: data.description,
        status: finalStatus,
        createdAt: sql`datetime('now', '-3 hours')`,
        updatedAt: sql`datetime('now', '-3 hours')`,
      });
    });

    return await transactionService.getTransactionById(
      transactionId,
      data.userID
    );
  },

  updateTransaction: async (
    id: string,
    userID: string,
    data: UpdateTransactionInput
  ): Promise<TransactionWithDetails> => {
    const oldTx = await transactionService.getTransactionById(id, userID);

    const targetType = data.type ?? oldTx.type;
    const targetAmount = data.amount ?? oldTx.amount;
    const targetAccountID = data.accountID ?? oldTx.accountID;
    const targetToAccountID =
      targetType === "Transfer"
        ? data.toAccountID !== undefined
          ? data.toAccountID
          : oldTx.toAccountID
        : null;
    const rawCategoryID =
      targetType === "Transfer"
        ? null
        : data.categoryID !== undefined
        ? data.categoryID
        : oldTx.categoryID;
    const targetCategoryID =
      rawCategoryID && rawCategoryID.trim() !== "" ? rawCategoryID : null;

    const rawEntityID =
      targetType === "Transfer"
        ? null
        : data.entityID !== undefined
        ? data.entityID
        : oldTx.entityID;
    const targetEntityID =
      rawEntityID && rawEntityID.trim() !== "" ? rawEntityID : null;
    const targetDate = data.date ?? oldTx.date;
    const targetDescription = data.description ?? oldTx.description;

    if (targetType === "Transfer") {
      if (!targetToAccountID) {
        throw new AppError(
          "La cuenta destino es obligatoria para transferencias",
          400,
          "DESTINATION_ACCOUNT_REQUIRED"
        );
      }
      if (targetToAccountID === targetAccountID) {
        throw new AppError(
          "La cuenta destino no puede ser la misma que la cuenta origen",
          400,
          "SAME_SOURCE_DESTINATION"
        );
      }
    }

    // Validar entidades/categorías nuevas si cambiaron
    if (targetCategoryID) {
      const cat = await categoryService.getCategoryById(targetCategoryID, userID);
      if (cat.status === "Inactive") {
        throw new AppError("La categoría seleccionada se encuentra inactiva", 400, "INACTIVE_CATEGORY");
      }
    }
    if (targetEntityID) {
      const ent = await entityService.getEntityById(targetEntityID, userID);
      if (ent.status === "Inactive") {
        throw new AppError("La entidad seleccionada se encuentra inactiva", 400, "INACTIVE_ENTITY");
      }
    }

    await db.transaction(async (tx) => {
      // 1. REVERTIR IMPACTO DE LA TRANSACCIÓN ANTERIOR
      const currentOldSource = await tx
        .select()
        .from(accounts)
        .where(eq(accounts.id, oldTx.accountID))
        .get();

      if (!currentOldSource) {
        throw new AppError("Cuenta origen anterior no encontrada", 404);
      }

      const isOldCreditCard = isCreditCard(currentOldSource.type, currentOldSource.tag);

      if (oldTx.type === "Income") {
        // En TC un ingreso reduce la deuda; al revertir, se suma de nuevo la deuda
        const revertedBalance = isOldCreditCard
          ? (currentOldSource.amount ?? 0) + oldTx.amount
          : (currentOldSource.amount ?? 0) - oldTx.amount;

        await tx
          .update(accounts)
          .set({
            amount: revertedBalance,
            updatedAt: sql`datetime('now', '-3 hours')`,
          })
          .where(eq(accounts.id, oldTx.accountID));
      } else if (oldTx.type === "Expense") {
        // En TC un gasto aumenta la deuda; al revertir, se resta la deuda
        const revertedBalance = isOldCreditCard
          ? (currentOldSource.amount ?? 0) - oldTx.amount
          : (currentOldSource.amount ?? 0) + oldTx.amount;

        await tx
          .update(accounts)
          .set({
            amount: revertedBalance,
            updatedAt: sql`datetime('now', '-3 hours')`,
          })
          .where(eq(accounts.id, oldTx.accountID));
      } else if (oldTx.type === "Transfer" && oldTx.toAccountID) {
        const currentOldDest = await tx
          .select()
          .from(accounts)
          .where(eq(accounts.id, oldTx.toAccountID))
          .get();

        const isDestCreditCard = currentOldDest
          ? isCreditCard(currentOldDest.type, currentOldDest.tag)
          : false;

        const revertedSource = isOldCreditCard
          ? (currentOldSource.amount ?? 0) - oldTx.amount
          : (currentOldSource.amount ?? 0) + oldTx.amount;

        await tx
          .update(accounts)
          .set({
            amount: revertedSource,
            updatedAt: sql`datetime('now', '-3 hours')`,
          })
          .where(eq(accounts.id, oldTx.accountID));

        if (currentOldDest) {
          const revertedDest = isDestCreditCard
            ? (currentOldDest.amount ?? 0) + oldTx.amount
            : (currentOldDest.amount ?? 0) - oldTx.amount;

          await tx
            .update(accounts)
            .set({
              amount: revertedDest,
              updatedAt: sql`datetime('now', '-3 hours')`,
            })
            .where(eq(accounts.id, oldTx.toAccountID));
        }
      }

      // 2. VALIDAR Y APLICAR NUEVA TRANSACCIÓN
      const newSourceAccount = await tx
        .select()
        .from(accounts)
        .where(eq(accounts.id, targetAccountID))
        .get();

      if (!newSourceAccount) {
        throw new AppError("Cuenta origen no encontrada", 404);
      }

      if (newSourceAccount.status === "Inactive") {
        throw new AppError("No se pueden asociar transacciones a una cuenta inactiva", 400, "INACTIVE_ACCOUNT");
      }

      const isNewCreditCard = isCreditCard(newSourceAccount.type, newSourceAccount.tag);

      let newDestAccount: any = null;
      if (targetType === "Transfer" && targetToAccountID) {
        newDestAccount = await tx
          .select()
          .from(accounts)
          .where(eq(accounts.id, targetToAccountID))
          .get();

        if (!newDestAccount) {
          throw new AppError("Cuenta destino no encontrada", 404);
        }

        if (newDestAccount.status === "Inactive") {
          throw new AppError("La cuenta destino seleccionada se encuentra inactiva", 400, "INACTIVE_ACCOUNT");
        }
      }

      if (targetType === "Expense" || targetType === "Transfer") {
        const currentBal = newSourceAccount.amount ?? 0;
        if (!isNewCreditCard && targetAmount > currentBal) {
          throw new AppError(
            "Saldo insuficiente en la cuenta origen",
            400,
            "INSUFFICIENT_FUNDS"
          );
        }
      }

      const updateInstallmentsCount = data.installments ?? 1;

      if (updateInstallmentsCount > 1) {
        if (!isNewCreditCard) {
          throw new AppError(
            "Solo se pueden registrar cuotas con tarjetas de crédito",
            400,
            "CREDIT_CARD_REQUIRED"
          );
        }
        if (targetType !== "Expense") {
          throw new AppError(
            "Las cuotas solo aplican para transacciones de tipo Egreso",
            400,
            "EXPENSE_REQUIRED_FOR_INSTALLMENTS"
          );
        }

        const installmentAmount = Math.floor(targetAmount / updateInstallmentsCount);
        const remainder = targetAmount - installmentAmount * updateInstallmentsCount;
        const baseDescription = (targetDescription || "").replace(/\s*\(Cuota \d+\/\d+\)\s*$/i, "").trim();

        // Actualizar la transacción actual como Cuota 1
        await tx
          .update(transactions)
          .set({
            type: targetType,
            amount: installmentAmount + remainder,
            accountID: targetAccountID,
            toAccountID: null,
            categoryID: targetCategoryID,
            entityID: targetEntityID,
            date: targetDate,
            description: `${baseDescription} (Cuota 1/${updateInstallmentsCount})`,
            updatedAt: sql`datetime('now', '-3 hours')`,
          })
          .where(and(eq(transactions.id, id), eq(transactions.userID, userID)));

        // Generar e insertar las cuotas restantes
        const extraInstallments: NewTransaction[] = [];
        for (let i = 2; i <= updateInstallmentsCount; i++) {
          extraInstallments.push({
            id: crypto.randomUUID(),
            userID,
            type: targetType,
            amount: installmentAmount,
            accountID: targetAccountID,
            toAccountID: null,
            categoryID: targetCategoryID,
            entityID: targetEntityID,
            date: addMonthsToDate(targetDate, i - 1),
            description: `${baseDescription} (Cuota ${i}/${updateInstallmentsCount})`,
            createdAt: sql`datetime('now', '-3 hours')` as unknown as string,
            updatedAt: sql`datetime('now', '-3 hours')` as unknown as string,
          });
        }
        if (extraInstallments.length > 0) {
          await tx.insert(transactions).values(extraInstallments);
        }

        // Actualizar deuda de la tarjeta con el monto total
        const newBalance = (newSourceAccount.amount ?? 0) + targetAmount;
        await tx
          .update(accounts)
          .set({ amount: newBalance, updatedAt: sql`datetime('now', '-3 hours')` })
          .where(eq(accounts.id, newSourceAccount.id));
      } else {
        // Actualización normal (1 cuota)
        await tx
          .update(transactions)
          .set({
            type: targetType,
            amount: targetAmount,
            accountID: targetAccountID,
            toAccountID: targetToAccountID,
            categoryID: targetCategoryID,
            entityID: targetEntityID,
            date: targetDate,
            description: targetDescription,
            updatedAt: sql`datetime('now', '-3 hours')`,
          })
          .where(and(eq(transactions.id, id), eq(transactions.userID, userID)));

        if (targetType === "Income") {
          const newBalance = isNewCreditCard
            ? (newSourceAccount.amount ?? 0) - targetAmount
            : (newSourceAccount.amount ?? 0) + targetAmount;

          await tx
            .update(accounts)
            .set({ amount: newBalance, updatedAt: sql`datetime('now', '-3 hours')` })
            .where(eq(accounts.id, newSourceAccount.id));
        } else if (targetType === "Expense") {
          const newBalance = isNewCreditCard
            ? (newSourceAccount.amount ?? 0) + targetAmount
            : (newSourceAccount.amount ?? 0) - targetAmount;

          await tx
            .update(accounts)
            .set({ amount: newBalance, updatedAt: sql`datetime('now', '-3 hours')` })
            .where(eq(accounts.id, newSourceAccount.id));
        } else if (targetType === "Transfer" && newDestAccount) {
          const isDestCreditCard = isCreditCard(newDestAccount.type, newDestAccount.tag);
          const newSourceBalance = isNewCreditCard
            ? (newSourceAccount.amount ?? 0) + targetAmount
            : (newSourceAccount.amount ?? 0) - targetAmount;
          const newDestBalance = isDestCreditCard
            ? (newDestAccount.amount ?? 0) - targetAmount
            : (newDestAccount.amount ?? 0) + targetAmount;

          await tx
            .update(accounts)
            .set({ amount: newSourceBalance, updatedAt: sql`datetime('now', '-3 hours')` })
            .where(eq(accounts.id, newSourceAccount.id));

          await tx
            .update(accounts)
            .set({ amount: newDestBalance, updatedAt: sql`datetime('now', '-3 hours')` })
            .where(eq(accounts.id, newDestAccount.id));
        }
      }

      // Si la transacción está vinculada a un movimiento de deuda, sincronizar el movimiento y recalcular el estado de la deuda
      const linkedMovements = await tx
        .select()
        .from(debtMovements)
        .where(eq(debtMovements.transactionID, id))
        .all();

      for (const linked of linkedMovements) {
        await tx
          .update(debtMovements)
          .set({
            amount: targetAmount,
            date: targetDate,
          })
          .where(eq(debtMovements.id, linked.id));

        const debt = await tx
          .select()
          .from(debts)
          .where(eq(debts.id, linked.debtID))
          .get();

        if (debt) {
          const allMovements = await tx
            .select()
            .from(debtMovements)
            .where(eq(debtMovements.debtID, debt.id))
            .all();

          const totalCharges = allMovements
            .filter((m) => m.type === "CHARGE")
            .reduce((sum, m) => sum + m.amount, 0);

          const totalPayments = allMovements
            .filter((m) => m.type === "PAYMENT")
            .reduce((sum, m) => sum + m.amount, 0);

          const currentBalance = (debt.initialAmount ?? 0) + totalCharges - totalPayments;
          const newStatus: "Pending" | "Settled" = currentBalance <= 0 ? "Settled" : "Pending";

          await tx
            .update(debts)
            .set({
              status: newStatus,
              updatedAt: sql`datetime('now', '-3 hours')`,
            })
            .where(eq(debts.id, debt.id));
        }
      }
    });

    return await transactionService.getTransactionById(id, userID);
  },

  deleteTransaction: async (id: string, userID: string): Promise<void> => {
    const txToDelete = await transactionService.getTransactionById(id, userID);

    await db.transaction(async (tx) => {
      // Si la transacción pertenece a un grupo de cuotas, revertir y eliminar todo el grupo atómicamente
      if (txToDelete.installmentGroupId) {
        // 1. Busca TODAS las transacciones que compartan ese mismo installmentGroupId
        const groupTransactions = await tx
          .select()
          .from(transactions)
          .where(
            and(
              eq(transactions.installmentGroupId, txToDelete.installmentGroupId),
              eq(transactions.userID, userID)
            )
          )
          .all();

        // 2. Suma el monto total de todas las cuotas del grupo
        const totalGroupAmount = groupTransactions.reduce((sum, t) => sum + t.amount, 0);

        // 3. Itera sobre TODAS las cuotas del grupo con status === 'paid'.
        // Contamos totalPaidAmount incluso si payingAccountID pasó a null (cuenta eliminada),
        // para no restar dos veces la deuda en la tarjeta de crédito.
        const paidInstallments = groupTransactions.filter(
          (t) => t.status === "paid"
        );
        let totalPaidAmount = 0;

        for (const paidInst of paidInstallments) {
          totalPaidAmount += paidInst.amount;

          if (!paidInst.payingAccountID) {
            continue;
          }

          const payingAccount = await tx
            .select()
            .from(accounts)
            .where(eq(accounts.id, paidInst.payingAccountID))
            .get();

          if (payingAccount) {
            const isPayingCC = isCreditCard(payingAccount.type, payingAccount.tag);
            const restoredPayingBalance = isPayingCC
              ? (payingAccount.amount ?? 0) - paidInst.amount
              : (payingAccount.amount ?? 0) + paidInst.amount;

            await tx
              .update(accounts)
              .set({
                amount: restoredPayingBalance,
                updatedAt: sql`datetime('now', '-3 hours')`,
              })
              .where(eq(accounts.id, payingAccount.id));
          }
        }

        // 4. Revierte el saldo total en la tarjeta de crédito
        // En TC: La compra original aumentó deuda en totalGroupAmount, y cada cuota pagada redujo deuda en paidInst.amount.
        // Al revertir: restaurar los pagos (+ totalPaidAmount deuda) y restar la compra original (- totalGroupAmount deuda).
        const sourceAccount = await tx
          .select()
          .from(accounts)
          .where(eq(accounts.id, txToDelete.accountID))
          .get();

        if (sourceAccount) {
          const isSourceCreditCard = isCreditCard(sourceAccount.type, sourceAccount.tag);
          const restoredBalance = isSourceCreditCard
            ? (sourceAccount.amount ?? 0) + totalPaidAmount - totalGroupAmount
            : (sourceAccount.amount ?? 0) - totalPaidAmount + totalGroupAmount;

          await tx
            .update(accounts)
            .set({
              amount: restoredBalance,
              updatedAt: sql`datetime('now', '-3 hours')`,
            })
            .where(eq(accounts.id, sourceAccount.id));
        }

        // Revertir y eliminar movimientos de deuda vinculados si existieran
        const groupTxIds = groupTransactions.map((t) => t.id);
        if (groupTxIds.length > 0) {
          const linkedMovements = await tx
            .select()
            .from(debtMovements)
            .where(inArray(debtMovements.transactionID, groupTxIds))
            .all();

          for (const linked of linkedMovements) {
            await cleanupLinkedDebtMovement(tx, linked);

            await tx
              .delete(debtMovements)
              .where(eq(debtMovements.id, linked.id));

            const debt = await tx
              .select()
              .from(debts)
              .where(eq(debts.id, linked.debtID))
              .get();

            if (debt) {
              const allMovements = await tx
                .select()
                .from(debtMovements)
                .where(eq(debtMovements.debtID, debt.id))
                .all();

              const totalCharges = allMovements
                .filter((m) => m.type === "CHARGE")
                .reduce((sum, m) => sum + m.amount, 0);

              const totalPayments = allMovements
                .filter((m) => m.type === "PAYMENT")
                .reduce((sum, m) => sum + m.amount, 0);

              const currentBalance = (debt.initialAmount ?? 0) + totalCharges - totalPayments;
              const newStatus: "Pending" | "Settled" = currentBalance <= 0 ? "Settled" : "Pending";

              await tx
                .update(debts)
                .set({
                  status: newStatus,
                  updatedAt: sql`datetime('now', '-3 hours')`,
                })
                .where(eq(debts.id, debt.id));
            }
          }
        }

        // 4. Elimina todas las transacciones del grupo dentro del mismo bloque db.transaction()
        await tx
          .delete(transactions)
          .where(
            and(
              eq(transactions.installmentGroupId, txToDelete.installmentGroupId),
              eq(transactions.userID, userID)
            )
          );

        return;
      }

      // Revertir impacto en cuentas (transacción individual)
      // Si es una compra en 1 pago con tarjeta que ya había sido pagada (status === 'paid'),
      // reembolsar la cuenta pagadora (si aún existe) y nunca restar de nuevo la deuda en la tarjeta.
      const isPaidSingleCardExpense = txToDelete.status === "paid";

      if (isPaidSingleCardExpense) {
        if (txToDelete.payingAccountID) {
          const payingAccount = await tx
            .select()
            .from(accounts)
            .where(eq(accounts.id, txToDelete.payingAccountID))
            .get();

          if (payingAccount) {
            const isPayingCC = isCreditCard(payingAccount.type, payingAccount.tag);
            const restoredPayingBalance = isPayingCC
              ? (payingAccount.amount ?? 0) - txToDelete.amount
              : (payingAccount.amount ?? 0) + txToDelete.amount;

            await tx
              .update(accounts)
              .set({
                amount: restoredPayingBalance,
                updatedAt: sql`datetime('now', '-3 hours')`,
              })
              .where(eq(accounts.id, payingAccount.id));
          }
        }
      } else {
        const sourceAccount = await tx
          .select()
          .from(accounts)
          .where(eq(accounts.id, txToDelete.accountID))
          .get();

        if (sourceAccount) {
          const isSourceCreditCard = isCreditCard(sourceAccount.type, sourceAccount.tag);

          if (txToDelete.type === "Income") {
            const restoredBalance = isSourceCreditCard
              ? (sourceAccount.amount ?? 0) + txToDelete.amount
              : (sourceAccount.amount ?? 0) - txToDelete.amount;

            await tx
              .update(accounts)
              .set({
                amount: restoredBalance,
                updatedAt: sql`datetime('now', '-3 hours')`,
              })
              .where(eq(accounts.id, sourceAccount.id));
          } else if (txToDelete.type === "Expense") {
            const restoredBalance = isSourceCreditCard
              ? (sourceAccount.amount ?? 0) - txToDelete.amount
              : (sourceAccount.amount ?? 0) + txToDelete.amount;

            await tx
              .update(accounts)
              .set({
                amount: restoredBalance,
                updatedAt: sql`datetime('now', '-3 hours')`,
              })
              .where(eq(accounts.id, sourceAccount.id));
          } else if (txToDelete.type === "Transfer" && txToDelete.toAccountID) {
            const destAccount = await tx
              .select()
              .from(accounts)
              .where(eq(accounts.id, txToDelete.toAccountID))
              .get();

            const isDestCreditCard = destAccount
              ? isCreditCard(destAccount.type, destAccount.tag)
              : false;

            const restoredSource = isSourceCreditCard
              ? (sourceAccount.amount ?? 0) - txToDelete.amount
              : (sourceAccount.amount ?? 0) + txToDelete.amount;

            await tx
              .update(accounts)
              .set({
                amount: restoredSource,
                updatedAt: sql`datetime('now', '-3 hours')`,
              })
              .where(eq(accounts.id, sourceAccount.id));

            if (destAccount) {
              const restoredDest = isDestCreditCard
                ? (destAccount.amount ?? 0) + txToDelete.amount
                : (destAccount.amount ?? 0) - txToDelete.amount;

              await tx
                .update(accounts)
                .set({
                  amount: restoredDest,
                  updatedAt: sql`datetime('now', '-3 hours')`,
                })
                .where(eq(accounts.id, destAccount.id));
            }
          }
        }
      }

      // Revertir y eliminar movimiento de deuda vinculado si existía
      const linkedMovements = await tx
        .select()
        .from(debtMovements)
        .where(eq(debtMovements.transactionID, id))
        .all();

      for (const linked of linkedMovements) {
        await cleanupLinkedDebtMovement(tx, linked);

        await tx
          .delete(debtMovements)
          .where(eq(debtMovements.id, linked.id));

        const debt = await tx
          .select()
          .from(debts)
          .where(eq(debts.id, linked.debtID))
          .get();

        if (debt) {
          const allMovements = await tx
            .select()
            .from(debtMovements)
            .where(eq(debtMovements.debtID, debt.id))
            .all();

          const totalCharges = allMovements
            .filter((m) => m.type === "CHARGE")
            .reduce((sum, m) => sum + m.amount, 0);

          const totalPayments = allMovements
            .filter((m) => m.type === "PAYMENT")
            .reduce((sum, m) => sum + m.amount, 0);

          const currentBalance = (debt.initialAmount ?? 0) + totalCharges - totalPayments;
          const newStatus: "Pending" | "Settled" = currentBalance <= 0 ? "Settled" : "Pending";

          await tx
            .update(debts)
            .set({
              status: newStatus,
              updatedAt: sql`datetime('now', '-3 hours')`,
            })
            .where(eq(debts.id, debt.id));
        }
      }

      await tx
        .delete(transactions)
        .where(and(eq(transactions.id, id), eq(transactions.userID, userID)));
    });
  },

  payInstallment: async (
    transactionId: string,
    accountId: string,
    userId: string,
    extraFeeAmount = 0
  ): Promise<TransactionWithDetails> => {
    const safeExtraFee = normalizeExtraFee(extraFeeAmount);

    return await db.transaction(async (tx) => {
      // 1. Busca la cuota por ID y valida que exista, pertenezca al usuario y status === 'pending'
      const installment = await tx
        .select()
        .from(transactions)
        .where(and(eq(transactions.id, transactionId), eq(transactions.userID, userId)))
        .get();

      if (!installment) {
        throw new AppError("Cuota no encontrada", 404, "TRANSACTION_NOT_FOUND");
      }

      if (installment.status !== "pending") {
        throw new AppError("La cuota no se encuentra pendiente de pago", 400, "INVALID_INSTALLMENT_STATUS");
      }

      // 2. Busca la cuenta de pago (accountId). Valida existencia, activo y pertenencia
      const payingAccount = await tx
        .select()
        .from(accounts)
        .where(and(eq(accounts.id, accountId), eq(accounts.userID, userId)))
        .get();

      if (!payingAccount) {
        throw new AppError("Cuenta de pago no encontrada", 404, "ACCOUNT_NOT_FOUND");
      }

      if (payingAccount.status !== "Active") {
        throw new AppError("No se pueden registrar pagos con una cuenta inactiva", 400, "INACTIVE_ACCOUNT");
      }

      if (payingAccount.id === installment.accountID) {
        throw new AppError("No puedes pagar la cuota utilizando la misma tarjeta de crédito", 400, "SAME_ACCOUNT_PAYMENT");
      }

      // 3. No permitir pagar cuotas utilizando otra tarjeta de crédito y validar saldo suficiente
      const isPayingCard = isCreditCard(payingAccount.type, payingAccount.tag);
      if (isPayingCard) {
        throw new AppError(
          "No puedes pagar una cuota utilizando una tarjeta de crédito. Selecciona una cuenta bancaria, billetera o efectivo.",
          400,
          "CREDIT_CARD_PAYING_ACCOUNT_NOT_ALLOWED"
        );
      }

      const totalDebit = installment.amount + safeExtraFee;
      if ((payingAccount.amount ?? 0) < totalDebit) {
        throw new AppError("Saldo insuficiente en la cuenta de pago", 400, "INSUFFICIENT_FUNDS");
      }

      // 4. Buscar tarjeta de crédito asociada a la cuota
      const ccAccount = await tx
        .select()
        .from(accounts)
        .where(and(eq(accounts.id, installment.accountID), eq(accounts.userID, userId)))
        .get();

      if (!ccAccount) {
        throw new AppError("Tarjeta de crédito asociada a la cuota no encontrada", 404, "ACCOUNT_NOT_FOUND");
      }

      // 5. Claim atómico para evitar doble pago concurrente
      const claimed = await tx
        .update(transactions)
        .set({
          status: "paid",
          payingAccountID: payingAccount.id,
          updatedAt: sql`datetime('now', '-3 hours')`,
        })
        .where(
          and(
            eq(transactions.id, installment.id),
            eq(transactions.userID, userId),
            eq(transactions.status, "pending")
          )
        )
        .returning({ id: transactions.id });

      if (claimed.length === 0) {
        throw new AppError("La cuota ya no se encuentra pendiente de pago", 400, "INVALID_INSTALLMENT_STATUS");
      }

      // 6. Resta el total debitado (cuota + mantenimiento/impuestos) al saldo de la cuenta de pago
      const newPayingBalance = (payingAccount.amount ?? 0) - totalDebit;

      await tx
        .update(accounts)
        .set({
          amount: newPayingBalance,
          updatedAt: sql`datetime('now', '-3 hours')`,
        })
        .where(eq(accounts.id, payingAccount.id));

      // 7. Resta solo el monto de la cuota a la deuda de la tarjeta de crédito (liberando límite disponible)
      const newCcBalance = (ccAccount.amount ?? 0) - installment.amount;

      await tx
        .update(accounts)
        .set({
          amount: newCcBalance,
          updatedAt: sql`datetime('now', '-3 hours')`,
        })
        .where(eq(accounts.id, ccAccount.id));

      // 8. Si hubo mantenimiento/impuestos del resumen, registrar el egreso en la cuenta de pago
      if (safeExtraFee > 0) {
        const cardLabel = ccAccount.bank
          ? `${ccAccount.bank} - ${ccAccount.name}`
          : ccAccount.name;
        await tx.insert(transactions).values({
          id: crypto.randomUUID(),
          userID: userId,
          type: "Expense",
          amount: safeExtraFee,
          accountID: payingAccount.id,
          toAccountID: null,
          categoryID: null,
          entityID: null,
          installmentGroupId: null,
          status: "completed",
          payingAccountID: null,
          date: getArgentinaTodayDate(),
          description: `Mantenimiento e impuestos del resumen (${cardLabel})`,
          createdAt: sql`datetime('now', '-3 hours')` as unknown as string,
          updatedAt: sql`datetime('now', '-3 hours')` as unknown as string,
        });
      }

      // 9. Retorna la cuota original actualizada
      const updatedRow = await tx
        .select({
          transaction: transactions,
          account: accounts,
          toAccount: toAccounts,
          payingAccount: payingAccounts,
          category: categories,
          entity: entities,
        })
        .from(transactions)
        .leftJoin(accounts, eq(transactions.accountID, accounts.id))
        .leftJoin(toAccounts, eq(transactions.toAccountID, toAccounts.id))
        .leftJoin(payingAccounts, eq(transactions.payingAccountID, payingAccounts.id))
        .leftJoin(categories, eq(transactions.categoryID, categories.id))
        .leftJoin(entities, eq(transactions.entityID, entities.id))
        .where(eq(transactions.id, installment.id))
        .get();

      if (!updatedRow) {
        throw new AppError("Error al recuperar la cuota actualizada", 500, "INSTALLMENT_UPDATE_FAILED");
      }

      return {
        ...updatedRow.transaction,
        account: updatedRow.account?.id ? updatedRow.account : null,
        toAccount: updatedRow.toAccount?.id ? updatedRow.toAccount : null,
        payingAccount: updatedRow.payingAccount?.id ? updatedRow.payingAccount : null,
        category: updatedRow.category?.id ? updatedRow.category : null,
        entity: updatedRow.entity?.id ? updatedRow.entity : null,
      };
    });
  },

  payInstallmentsBatch: async (
    transactionIds: string[],
    accountId: string,
    userId: string,
    extraFeeAmount = 0
  ): Promise<{
    paidCount: number;
    totalAmount: number;
    extraFeeAmount: number;
    totalDebited: number;
    transactionIds: string[];
  }> => {
    const safeExtraFee = normalizeExtraFee(extraFeeAmount);
    const uniqueIds = Array.from(new Set(transactionIds));
    if (uniqueIds.length === 0) {
      throw new AppError("Debe seleccionar al menos una cuota", 400, "EMPTY_BATCH");
    }

    return await db.transaction(async (tx) => {
      // 1. Load and verify ownership + pending status for every installment in the batch
      const rows = await tx
        .select()
        .from(transactions)
        .where(
          and(
            inArray(transactions.id, uniqueIds),
            eq(transactions.userID, userId)
          )
        )
        .all();

      if (rows.length !== uniqueIds.length) {
        throw new AppError("Una o más cuotas no fueron encontradas", 404, "TRANSACTION_NOT_FOUND");
      }

      for (const inst of rows) {
        if (inst.status !== "pending") {
          throw new AppError(
            "Una o más cuotas ya no se encuentran pendientes de pago",
            400,
            "INVALID_INSTALLMENT_STATUS"
          );
        }
      }

      // 2. Validate paying account existence, status, type, and total funds upfront
      const payingAccount = await tx
        .select()
        .from(accounts)
        .where(and(eq(accounts.id, accountId), eq(accounts.userID, userId)))
        .get();

      if (!payingAccount) {
        throw new AppError("Cuenta de pago no encontrada", 404, "ACCOUNT_NOT_FOUND");
      }

      if (payingAccount.status !== "Active") {
        throw new AppError("No se pueden registrar pagos con una cuenta inactiva", 400, "INACTIVE_ACCOUNT");
      }

      if (isCreditCard(payingAccount.type, payingAccount.tag)) {
        throw new AppError(
          "No puedes pagar cuotas utilizando una tarjeta de crédito. Selecciona una cuenta bancaria, billetera o efectivo.",
          400,
          "CREDIT_CARD_PAYING_ACCOUNT_NOT_ALLOWED"
        );
      }

      let totalAmount = 0;
      const totalsByCard = new Map<string, number>();

      for (const inst of rows) {
        if (inst.accountID === payingAccount.id) {
          throw new AppError(
            "No puedes pagar las cuotas utilizando la misma tarjeta de crédito",
            400,
            "SAME_ACCOUNT_PAYMENT"
          );
        }
        totalAmount += inst.amount;
        totalsByCard.set(inst.accountID, (totalsByCard.get(inst.accountID) ?? 0) + inst.amount);
      }

      const totalDebited = totalAmount + safeExtraFee;
      if ((payingAccount.amount ?? 0) < totalDebited) {
        throw new AppError(
          "Saldo insuficiente en la cuenta de pago para cubrir el total del resumen",
          400,
          "INSUFFICIENT_FUNDS"
        );
      }

      // 3. Verify all associated credit card accounts exist and belong to the user
      const ccAccountIds = Array.from(totalsByCard.keys());
      const ccAccounts = await tx
        .select()
        .from(accounts)
        .where(
          and(
            inArray(accounts.id, ccAccountIds),
            eq(accounts.userID, userId)
          )
        )
        .all();

      if (ccAccounts.length !== ccAccountIds.length) {
        throw new AppError("Tarjeta de crédito asociada a las cuotas no encontrada", 404, "ACCOUNT_NOT_FOUND");
      }

      // 4. Atomic claim: transition every installment from pending -> paid in one statement
      const claimed = await tx
        .update(transactions)
        .set({
          status: "paid",
          payingAccountID: payingAccount.id,
          updatedAt: sql`datetime('now', '-3 hours')`,
        })
        .where(
          and(
            inArray(transactions.id, uniqueIds),
            eq(transactions.userID, userId),
            eq(transactions.status, "pending")
          )
        )
        .returning({ id: transactions.id });

      if (claimed.length !== uniqueIds.length) {
        throw new AppError(
          "Una o más cuotas ya fueron pagadas en otro proceso",
          400,
          "INVALID_INSTALLMENT_STATUS"
        );
      }

      // 5. Deduct total statement debit (installments + optional maintenance/taxes) from paying account
      await tx
        .update(accounts)
        .set({
          amount: (payingAccount.amount ?? 0) - totalDebited,
          updatedAt: sql`datetime('now', '-3 hours')`,
        })
        .where(eq(accounts.id, payingAccount.id));

      // 6. Deduct only each card's installment total from its credit card balance
      for (const ccAcc of ccAccounts) {
        const cardTotal = totalsByCard.get(ccAcc.id) ?? 0;
        await tx
          .update(accounts)
          .set({
            amount: (ccAcc.amount ?? 0) - cardTotal,
            updatedAt: sql`datetime('now', '-3 hours')`,
          })
          .where(eq(accounts.id, ccAcc.id));
      }

      // 7. Record optional statement maintenance/taxes as a completed Expense on the paying account
      if (safeExtraFee > 0) {
        const primaryCard = ccAccounts[0];
        const cardLabel =
          ccAccounts.length === 1 && primaryCard
            ? primaryCard.bank
              ? `${primaryCard.bank} - ${primaryCard.name}`
              : primaryCard.name
            : "Tarjetas de crédito";

        await tx.insert(transactions).values({
          id: crypto.randomUUID(),
          userID: userId,
          type: "Expense",
          amount: safeExtraFee,
          accountID: payingAccount.id,
          toAccountID: null,
          categoryID: null,
          entityID: null,
          installmentGroupId: null,
          status: "completed",
          payingAccountID: null,
          date: getArgentinaTodayDate(),
          description: `Mantenimiento e impuestos del resumen (${cardLabel})`,
          createdAt: sql`datetime('now', '-3 hours')` as unknown as string,
          updatedAt: sql`datetime('now', '-3 hours')` as unknown as string,
        });
      }

      return {
        paidCount: claimed.length,
        totalAmount,
        extraFeeAmount: safeExtraFee,
        totalDebited,
        transactionIds: uniqueIds,
      };
    });
  },

  unpayInstallment: async (
    transactionId: string,
    userId: string
  ): Promise<TransactionWithDetails> => {
    return await db.transaction(async (tx) => {
      // 1. Busca la transacción por transactionId y userId. Valida que exista y que su estado sea estrictamente status === 'paid'.
      const installment = await tx
        .select()
        .from(transactions)
        .where(and(eq(transactions.id, transactionId), eq(transactions.userID, userId)))
        .get();

      if (!installment) {
        throw new AppError("Cuota no encontrada", 404, "TRANSACTION_NOT_FOUND");
      }

      if (installment.status !== "paid") {
        throw new AppError("La cuota no se encuentra en estado pagada", 400, "INVALID_INSTALLMENT_STATUS");
      }

      // 2. Si tiene una cuenta pagadora asociada (payingAccountID):
      // Busca la cuenta pagadora y le devuelve el dinero.
      if (installment.payingAccountID) {
        const payingAccount = await tx
          .select()
          .from(accounts)
          .where(and(eq(accounts.id, installment.payingAccountID), eq(accounts.userID, userId)))
          .get();

        if (payingAccount) {
          const isPayingCard = isCreditCard(payingAccount.type, payingAccount.tag);
          const restoredPayingBalance = isPayingCard
            ? (payingAccount.amount ?? 0) - installment.amount
            : (payingAccount.amount ?? 0) + installment.amount;

          await tx
            .update(accounts)
            .set({
              amount: restoredPayingBalance,
              updatedAt: sql`datetime('now', '-3 hours')`,
            })
            .where(eq(accounts.id, payingAccount.id));
        }
      }

      // 3. Busca la tarjeta de crédito de la compra (installment.accountID).
      // Vuelve a cargar la deuda a la tarjeta de crédito (vuelve a ocupar el cupo/límite).
      const ccAccount = await tx
        .select()
        .from(accounts)
        .where(eq(accounts.id, installment.accountID))
        .get();

      if (ccAccount) {
        const isCc = isCreditCard(ccAccount.type, ccAccount.tag);
        const newCcBalance = isCc
          ? (ccAccount.amount ?? 0) + installment.amount
          : (ccAccount.amount ?? 0) - installment.amount;

        await tx
          .update(accounts)
          .set({
            amount: newCcBalance,
            updatedAt: sql`datetime('now', '-3 hours')`,
          })
          .where(eq(accounts.id, ccAccount.id));
      }

      // 4. Actualiza la transacción: status: 'pending', payingAccountID: null
      await tx
        .update(transactions)
        .set({
          status: "pending",
          payingAccountID: null,
          updatedAt: sql`datetime('now', '-3 hours')`,
        })
        .where(eq(transactions.id, installment.id));

      // 5. Retorna la transacción actualizada
      const updatedRow = await tx
        .select({
          transaction: transactions,
          account: accounts,
          toAccount: toAccounts,
          payingAccount: payingAccounts,
          category: categories,
          entity: entities,
        })
        .from(transactions)
        .leftJoin(accounts, eq(transactions.accountID, accounts.id))
        .leftJoin(toAccounts, eq(transactions.toAccountID, toAccounts.id))
        .leftJoin(payingAccounts, eq(transactions.payingAccountID, payingAccounts.id))
        .leftJoin(categories, eq(transactions.categoryID, categories.id))
        .leftJoin(entities, eq(transactions.entityID, entities.id))
        .where(eq(transactions.id, installment.id))
        .get();

      if (!updatedRow) {
        throw new AppError("Error al recuperar la cuota actualizada", 500, "INSTALLMENT_UPDATE_FAILED");
      }

      return {
        ...updatedRow.transaction,
        account: updatedRow.account?.id ? updatedRow.account : null,
        toAccount: updatedRow.toAccount?.id ? updatedRow.toAccount : null,
        payingAccount: updatedRow.payingAccount?.id ? updatedRow.payingAccount : null,
        category: updatedRow.category?.id ? updatedRow.category : null,
        entity: updatedRow.entity?.id ? updatedRow.entity : null,
      };
    });
  },

  getPendingInstallments: async (
    userId: string,
    month?: string | number,
    year?: string | number
  ): Promise<TransactionWithDetails[]> => {
    const conditions = [
      eq(transactions.userID, userId),
      eq(transactions.status, "pending"),
    ];

    if (year && month) {
      const formattedMonth = String(month).padStart(2, "0");
      conditions.push(like(transactions.date, `${year}-${formattedMonth}%`));
    } else if (year) {
      conditions.push(like(transactions.date, `${year}-%`));
    }

    const rows = await db
      .select({
        transaction: transactions,
        account: accounts,
        toAccount: toAccounts,
        payingAccount: payingAccounts,
        category: categories,
        entity: entities,
      })
      .from(transactions)
      .leftJoin(accounts, eq(transactions.accountID, accounts.id))
      .leftJoin(toAccounts, eq(transactions.toAccountID, toAccounts.id))
      .leftJoin(payingAccounts, eq(transactions.payingAccountID, payingAccounts.id))
      .leftJoin(categories, eq(transactions.categoryID, categories.id))
      .leftJoin(entities, eq(transactions.entityID, entities.id))
      .where(and(...conditions))
      .orderBy(transactions.date, transactions.createdAt);

    return rows.map((r) => ({
      ...r.transaction,
      account: r.account?.id ? r.account : null,
      toAccount: r.toAccount?.id ? r.toAccount : null,
      payingAccount: r.payingAccount?.id ? r.payingAccount : null,
      category: r.category?.id ? r.category : null,
      entity: r.entity?.id ? r.entity : null,
    }));
  },

  updateTransactionCategory: async (
    id: string,
    userID: string,
    categoryID: string | null
  ): Promise<TransactionWithDetails> => {
    const oldTx = await transactionService.getTransactionById(id, userID);

    if (oldTx.type === "Transfer") {
      throw new AppError("Las transferencias no llevan categoría", 400, "INVALID_TRANSACTION_TYPE");
    }

    const finalCategoryID =
      categoryID && categoryID.trim() !== "" ? categoryID : null;

    if (finalCategoryID) {
      const cat = await categoryService.getCategoryById(finalCategoryID, userID);
      if (cat.status === "Inactive") {
        throw new AppError(
          "No se pueden registrar transacciones con una categoría inactiva",
          400,
          "INACTIVE_CATEGORY"
        );
      }
    }

    if (oldTx.installmentGroupId) {
      await db
        .update(transactions)
        .set({
          categoryID: finalCategoryID,
          updatedAt: sql`datetime('now', '-3 hours')`,
        })
        .where(
          and(
            eq(transactions.installmentGroupId, oldTx.installmentGroupId),
            eq(transactions.userID, userID)
          )
        );
    } else {
      await db
        .update(transactions)
        .set({
          categoryID: finalCategoryID,
          updatedAt: sql`datetime('now', '-3 hours')`,
        })
        .where(and(eq(transactions.id, id), eq(transactions.userID, userID)));
    }

    return await transactionService.getTransactionById(id, userID);
  },
};
