"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.transactionService = void 0;
const db_1 = require("../../core/db/db");
const transactions_schema_1 = require("./transactions.schema");
const accounts_schema_1 = require("../accounts/accounts.schema");
const categories_schema_1 = require("../categories/categories.schema");
const entities_schema_1 = require("../entities/entities.schema");
const debts_schema_1 = require("../debts/debts.schema");
const AppError_1 = require("../../core/utils/AppError");
const drizzle_orm_1 = require("drizzle-orm");
const crypto_1 = __importDefault(require("crypto"));
const accounts_service_1 = require("../accounts/accounts.service");
const categories_service_1 = require("../categories/categories.service");
const entities_service_1 = require("../entities/entities.service");
const getArgentinaTodayDate = () => {
    const nowUtc3 = new Date(Date.now() - 3 * 60 * 60 * 1000);
    return nowUtc3.toISOString().split("T")[0];
};
const normalizeExtraFee = (rawFee) => {
    const fee = rawFee ?? 0;
    if (!Number.isInteger(fee) || fee < 0) {
        throw new AppError_1.AppError("El monto de mantenimiento/impuestos debe ser un número entero mayor o igual a 0", 400, "INVALID_EXTRA_FEE");
    }
    return fee;
};
const toAccounts = (0, drizzle_orm_1.aliasedTable)(accounts_schema_1.accounts, "to_accounts");
const payingAccounts = (0, drizzle_orm_1.aliasedTable)(accounts_schema_1.accounts, "paying_accounts");
const isCreditCard = (accountType, accountTag) => {
    if (accountType === "Credit Card")
        return true;
    if (accountTag &&
        (accountTag.toLowerCase().includes("crédito") ||
            accountTag.toLowerCase().includes("credito") ||
            accountTag.toLowerCase().includes("credit"))) {
        return true;
    }
    if (!accountType)
        return false;
    const lower = accountType.toLowerCase();
    return lower.includes("crédito") || lower.includes("credito") || lower.includes("credit");
};
const addMonthsToDate = (baseDateStr, monthsToAdd) => {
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
const getTodayDateStr = () => {
    const now = new Date();
    const utc = now.getTime() + now.getTimezoneOffset() * 60000;
    const argDate = new Date(utc - 3 * 3600000);
    const y = argDate.getFullYear();
    const m = String(argDate.getMonth() + 1).padStart(2, "0");
    const d = String(argDate.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
};
const cleanupLinkedDebtMovement = async (tx, linked) => {
    if (linked.type === "PAYMENT") {
        await tx
            .update(debts_schema_1.debtInstallments)
            .set({
            status: "pending",
            paymentMovementID: null,
            updatedAt: (0, drizzle_orm_1.sql) `datetime('now', '-3 hours')`,
        })
            .where((0, drizzle_orm_1.eq)(debts_schema_1.debtInstallments.paymentMovementID, linked.id));
    }
    else if (linked.type === "CHARGE") {
        const linkedInstallments = await tx
            .select()
            .from(debts_schema_1.debtInstallments)
            .where((0, drizzle_orm_1.eq)(debts_schema_1.debtInstallments.chargeMovementID, linked.id))
            .all();
        for (const inst of linkedInstallments) {
            if (inst.paymentMovementID) {
                const payMovement = await tx
                    .select()
                    .from(debts_schema_1.debtMovements)
                    .where((0, drizzle_orm_1.eq)(debts_schema_1.debtMovements.id, inst.paymentMovementID))
                    .get();
                if (payMovement) {
                    if (payMovement.transactionID) {
                        const payTx = await tx
                            .select()
                            .from(transactions_schema_1.transactions)
                            .where((0, drizzle_orm_1.eq)(transactions_schema_1.transactions.id, payMovement.transactionID))
                            .get();
                        if (payTx) {
                            const payAcc = await tx
                                .select()
                                .from(accounts_schema_1.accounts)
                                .where((0, drizzle_orm_1.eq)(accounts_schema_1.accounts.id, payTx.accountID))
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
                                    .update(accounts_schema_1.accounts)
                                    .set({
                                    amount: restoredBalance,
                                    updatedAt: (0, drizzle_orm_1.sql) `datetime('now', '-3 hours')`,
                                })
                                    .where((0, drizzle_orm_1.eq)(accounts_schema_1.accounts.id, payAcc.id));
                            }
                            await tx.delete(transactions_schema_1.transactions).where((0, drizzle_orm_1.eq)(transactions_schema_1.transactions.id, payTx.id));
                        }
                    }
                    await tx.delete(debts_schema_1.debtMovements).where((0, drizzle_orm_1.eq)(debts_schema_1.debtMovements.id, payMovement.id));
                }
            }
        }
        if (linkedInstallments.length > 0) {
            await tx
                .delete(debts_schema_1.debtInstallments)
                .where((0, drizzle_orm_1.eq)(debts_schema_1.debtInstallments.chargeMovementID, linked.id));
        }
    }
};
exports.transactionService = {
    getAllTransactions: async (userID, filters) => {
        const conditions = [(0, drizzle_orm_1.eq)(transactions_schema_1.transactions.userID, userID)];
        if (filters?.accountID) {
            conditions.push((0, drizzle_orm_1.or)((0, drizzle_orm_1.eq)(transactions_schema_1.transactions.accountID, filters.accountID), (0, drizzle_orm_1.eq)(transactions_schema_1.transactions.toAccountID, filters.accountID), (0, drizzle_orm_1.eq)(transactions_schema_1.transactions.payingAccountID, filters.accountID)));
        }
        if (filters?.type) {
            conditions.push((0, drizzle_orm_1.eq)(transactions_schema_1.transactions.type, filters.type));
        }
        if (filters?.year && filters?.month) {
            const formattedMonth = String(filters.month).padStart(2, "0");
            conditions.push((0, drizzle_orm_1.like)(transactions_schema_1.transactions.date, `${filters.year}-${formattedMonth}%`));
        }
        else if (filters?.year) {
            conditions.push((0, drizzle_orm_1.like)(transactions_schema_1.transactions.date, `${filters.year}-%`));
        }
        const page = filters?.page ? Math.max(1, Number(filters.page)) : undefined;
        const pageSize = filters?.pageSize ? Math.max(1, Number(filters.pageSize)) : undefined;
        const baseQuery = db_1.db
            .select({
            transaction: transactions_schema_1.transactions,
            account: accounts_schema_1.accounts,
            toAccount: toAccounts,
            payingAccount: payingAccounts,
            category: categories_schema_1.categories,
            entity: entities_schema_1.entities,
        })
            .from(transactions_schema_1.transactions)
            .leftJoin(accounts_schema_1.accounts, (0, drizzle_orm_1.eq)(transactions_schema_1.transactions.accountID, accounts_schema_1.accounts.id))
            .leftJoin(toAccounts, (0, drizzle_orm_1.eq)(transactions_schema_1.transactions.toAccountID, toAccounts.id))
            .leftJoin(payingAccounts, (0, drizzle_orm_1.eq)(transactions_schema_1.transactions.payingAccountID, payingAccounts.id))
            .leftJoin(categories_schema_1.categories, (0, drizzle_orm_1.eq)(transactions_schema_1.transactions.categoryID, categories_schema_1.categories.id))
            .leftJoin(entities_schema_1.entities, (0, drizzle_orm_1.eq)(transactions_schema_1.transactions.entityID, entities_schema_1.entities.id))
            .where((0, drizzle_orm_1.and)(...conditions))
            .orderBy((0, drizzle_orm_1.desc)(transactions_schema_1.transactions.date), (0, drizzle_orm_1.desc)(transactions_schema_1.transactions.createdAt));
        let rows;
        if (page && pageSize) {
            rows = await baseQuery.limit(pageSize).offset((page - 1) * pageSize).all();
        }
        else if (pageSize) {
            rows = await baseQuery.limit(pageSize).all();
        }
        else {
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
    getTransactionById: async (id, userID) => {
        const row = await db_1.db
            .select({
            transaction: transactions_schema_1.transactions,
            account: accounts_schema_1.accounts,
            toAccount: toAccounts,
            payingAccount: payingAccounts,
            category: categories_schema_1.categories,
            entity: entities_schema_1.entities,
        })
            .from(transactions_schema_1.transactions)
            .leftJoin(accounts_schema_1.accounts, (0, drizzle_orm_1.eq)(transactions_schema_1.transactions.accountID, accounts_schema_1.accounts.id))
            .leftJoin(toAccounts, (0, drizzle_orm_1.eq)(transactions_schema_1.transactions.toAccountID, toAccounts.id))
            .leftJoin(payingAccounts, (0, drizzle_orm_1.eq)(transactions_schema_1.transactions.payingAccountID, payingAccounts.id))
            .leftJoin(categories_schema_1.categories, (0, drizzle_orm_1.eq)(transactions_schema_1.transactions.categoryID, categories_schema_1.categories.id))
            .leftJoin(entities_schema_1.entities, (0, drizzle_orm_1.eq)(transactions_schema_1.transactions.entityID, entities_schema_1.entities.id))
            .where((0, drizzle_orm_1.and)((0, drizzle_orm_1.eq)(transactions_schema_1.transactions.id, id), (0, drizzle_orm_1.eq)(transactions_schema_1.transactions.userID, userID)))
            .get();
        if (!row) {
            throw new AppError_1.AppError("Transacción no encontrada", 404, "TRANSACTION_NOT_FOUND");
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
    createTransaction: async (data) => {
        // 1. Validar cuenta origen
        const sourceAccount = await accounts_service_1.accountService.getAccountById(data.accountID, data.userID);
        if (sourceAccount.status === "Inactive") {
            throw new AppError_1.AppError("No se pueden registrar transacciones con una cuenta inactiva", 400, "INACTIVE_ACCOUNT");
        }
        let destinationAccount = null;
        if (data.type === "Transfer") {
            if (!data.toAccountID) {
                throw new AppError_1.AppError("La cuenta destino es obligatoria para transferencias", 400, "DESTINATION_ACCOUNT_REQUIRED");
            }
            if (data.toAccountID === data.accountID) {
                throw new AppError_1.AppError("La cuenta destino no puede ser la misma que la cuenta origen", 400, "SAME_SOURCE_DESTINATION");
            }
            destinationAccount = await accounts_service_1.accountService.getAccountById(data.toAccountID, data.userID);
            if (destinationAccount.status === "Inactive") {
                throw new AppError_1.AppError("No se pueden realizar transferencias a una cuenta inactiva", 400, "INACTIVE_ACCOUNT");
            }
        }
        const finalCategoryID = data.type === "Transfer"
            ? null
            : data.categoryID && data.categoryID.trim() !== ""
                ? data.categoryID
                : null;
        const finalEntityID = data.type === "Transfer"
            ? null
            : data.entityID && data.entityID.trim() !== ""
                ? data.entityID
                : null;
        // 2. Validar categoría y entidad opcionales
        if (finalCategoryID) {
            const cat = await categories_service_1.categoryService.getCategoryById(finalCategoryID, data.userID);
            if (cat.status === "Inactive") {
                throw new AppError_1.AppError("No se pueden registrar transacciones con una categoría inactiva", 400, "INACTIVE_CATEGORY");
            }
        }
        if (finalEntityID) {
            const ent = await entities_service_1.entityService.getEntityById(finalEntityID, data.userID);
            if (ent.status === "Inactive") {
                throw new AppError_1.AppError("No se pueden registrar transacciones con una entidad inactiva", 400, "INACTIVE_ENTITY");
            }
        }
        // 3. Validar saldo disponible para Expense o Transfer (a menos que sea Tarjeta de Crédito)
        if (data.type === "Expense" || data.type === "Transfer") {
            const sourceBalance = sourceAccount.amount ?? 0;
            if (!isCreditCard(sourceAccount.type, sourceAccount.tag) && data.amount > sourceBalance) {
                throw new AppError_1.AppError("Saldo insuficiente en la cuenta origen", 400, "INSUFFICIENT_FUNDS");
            }
        }
        const installmentsCount = data.installments ?? 1;
        // Manejo de compras en cuotas con Tarjeta de Crédito
        if (installmentsCount > 1) {
            if (!isCreditCard(sourceAccount.type, sourceAccount.tag)) {
                throw new AppError_1.AppError("Solo se pueden registrar cuotas con tarjetas de crédito", 400, "CREDIT_CARD_REQUIRED");
            }
            if (data.type !== "Expense") {
                throw new AppError_1.AppError("Las cuotas solo aplican para transacciones de tipo Egreso", 400, "EXPENSE_REQUIRED_FOR_INSTALLMENTS");
            }
            const installmentAmount = Math.floor(data.amount / installmentsCount);
            const remainder = data.amount - installmentAmount * installmentsCount;
            const transactionsToInsert = [];
            const firstTransactionId = crypto_1.default.randomUUID();
            const installmentGroupId = crypto_1.default.randomUUID();
            for (let i = 1; i <= installmentsCount; i++) {
                const currentId = i === 1 ? firstTransactionId : crypto_1.default.randomUUID();
                const currentAmount = i === 1 ? installmentAmount + remainder : installmentAmount;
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
                    createdAt: (0, drizzle_orm_1.sql) `datetime('now', '-3 hours')`,
                    updatedAt: (0, drizzle_orm_1.sql) `datetime('now', '-3 hours')`,
                });
            }
            await db_1.db.transaction(async (tx) => {
                // En tarjetas de crédito, la deuda aumenta con el monto total de la compra
                const isCard = isCreditCard(sourceAccount.type, sourceAccount.tag);
                const newBalance = isCard
                    ? (sourceAccount.amount ?? 0) + data.amount
                    : (sourceAccount.amount ?? 0) - data.amount;
                await tx
                    .update(accounts_schema_1.accounts)
                    .set({ amount: newBalance, updatedAt: (0, drizzle_orm_1.sql) `datetime('now', '-3 hours')` })
                    .where((0, drizzle_orm_1.eq)(accounts_schema_1.accounts.id, sourceAccount.id));
                // Bulk insert de todas las cuotas generadas
                await tx.insert(transactions_schema_1.transactions).values(transactionsToInsert);
            });
            return await exports.transactionService.getTransactionById(firstTransactionId, data.userID);
        }
        const transactionId = crypto_1.default.randomUUID();
        // 4. Ejecutar cambios en BD de forma atómica
        await db_1.db.transaction(async (tx) => {
            // Actualizar saldos de las cuentas
            const isCard = isCreditCard(sourceAccount.type, sourceAccount.tag);
            if (data.type === "Income") {
                const newBalance = isCard
                    ? (sourceAccount.amount ?? 0) - data.amount
                    : (sourceAccount.amount ?? 0) + data.amount;
                await tx
                    .update(accounts_schema_1.accounts)
                    .set({ amount: newBalance, updatedAt: (0, drizzle_orm_1.sql) `datetime('now', '-3 hours')` })
                    .where((0, drizzle_orm_1.eq)(accounts_schema_1.accounts.id, sourceAccount.id));
            }
            else if (data.type === "Expense") {
                const newBalance = isCard
                    ? (sourceAccount.amount ?? 0) + data.amount
                    : (sourceAccount.amount ?? 0) - data.amount;
                await tx
                    .update(accounts_schema_1.accounts)
                    .set({ amount: newBalance, updatedAt: (0, drizzle_orm_1.sql) `datetime('now', '-3 hours')` })
                    .where((0, drizzle_orm_1.eq)(accounts_schema_1.accounts.id, sourceAccount.id));
            }
            else if (data.type === "Transfer") {
                const isDestCard = destinationAccount ? isCreditCard(destinationAccount.type, destinationAccount.tag) : false;
                const newSourceBalance = isCard
                    ? (sourceAccount.amount ?? 0) + data.amount
                    : (sourceAccount.amount ?? 0) - data.amount;
                const newDestBalance = isDestCard
                    ? (destinationAccount.amount ?? 0) - data.amount
                    : (destinationAccount.amount ?? 0) + data.amount;
                await tx
                    .update(accounts_schema_1.accounts)
                    .set({ amount: newSourceBalance, updatedAt: (0, drizzle_orm_1.sql) `datetime('now', '-3 hours')` })
                    .where((0, drizzle_orm_1.eq)(accounts_schema_1.accounts.id, sourceAccount.id));
                await tx
                    .update(accounts_schema_1.accounts)
                    .set({ amount: newDestBalance, updatedAt: (0, drizzle_orm_1.sql) `datetime('now', '-3 hours')` })
                    .where((0, drizzle_orm_1.eq)(accounts_schema_1.accounts.id, destinationAccount.id));
            }
            // Insertar transacción
            // Las compras en 1 pago con tarjeta de crédito también nacen como "pending"
            // para aparecer en cuotas/resumen pendiente del mes de vencimiento y poder pagarse.
            const finalStatus = isCard && data.type === "Expense" ? "pending" : data.status || "completed";
            await tx.insert(transactions_schema_1.transactions).values({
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
                createdAt: (0, drizzle_orm_1.sql) `datetime('now', '-3 hours')`,
                updatedAt: (0, drizzle_orm_1.sql) `datetime('now', '-3 hours')`,
            });
        });
        return await exports.transactionService.getTransactionById(transactionId, data.userID);
    },
    updateTransaction: async (id, userID, data) => {
        const oldTx = await exports.transactionService.getTransactionById(id, userID);
        const targetType = data.type ?? oldTx.type;
        const targetAmount = data.amount ?? oldTx.amount;
        const targetAccountID = data.accountID ?? oldTx.accountID;
        const targetToAccountID = targetType === "Transfer"
            ? data.toAccountID !== undefined
                ? data.toAccountID
                : oldTx.toAccountID
            : null;
        const rawCategoryID = targetType === "Transfer"
            ? null
            : data.categoryID !== undefined
                ? data.categoryID
                : oldTx.categoryID;
        const targetCategoryID = rawCategoryID && rawCategoryID.trim() !== "" ? rawCategoryID : null;
        const rawEntityID = targetType === "Transfer"
            ? null
            : data.entityID !== undefined
                ? data.entityID
                : oldTx.entityID;
        const targetEntityID = rawEntityID && rawEntityID.trim() !== "" ? rawEntityID : null;
        const targetDate = data.date ?? oldTx.date;
        const targetDescription = data.description ?? oldTx.description;
        if (targetType === "Transfer") {
            if (!targetToAccountID) {
                throw new AppError_1.AppError("La cuenta destino es obligatoria para transferencias", 400, "DESTINATION_ACCOUNT_REQUIRED");
            }
            if (targetToAccountID === targetAccountID) {
                throw new AppError_1.AppError("La cuenta destino no puede ser la misma que la cuenta origen", 400, "SAME_SOURCE_DESTINATION");
            }
        }
        // Validar entidades/categorías nuevas si cambiaron
        if (targetCategoryID) {
            const cat = await categories_service_1.categoryService.getCategoryById(targetCategoryID, userID);
            if (cat.status === "Inactive") {
                throw new AppError_1.AppError("La categoría seleccionada se encuentra inactiva", 400, "INACTIVE_CATEGORY");
            }
        }
        if (targetEntityID) {
            const ent = await entities_service_1.entityService.getEntityById(targetEntityID, userID);
            if (ent.status === "Inactive") {
                throw new AppError_1.AppError("La entidad seleccionada se encuentra inactiva", 400, "INACTIVE_ENTITY");
            }
        }
        await db_1.db.transaction(async (tx) => {
            // 1. REVERTIR IMPACTO DE LA TRANSACCIÓN ANTERIOR
            const currentOldSource = await tx
                .select()
                .from(accounts_schema_1.accounts)
                .where((0, drizzle_orm_1.eq)(accounts_schema_1.accounts.id, oldTx.accountID))
                .get();
            if (!currentOldSource) {
                throw new AppError_1.AppError("Cuenta origen anterior no encontrada", 404);
            }
            const isOldCreditCard = isCreditCard(currentOldSource.type, currentOldSource.tag);
            if (oldTx.type === "Income") {
                // En TC un ingreso reduce la deuda; al revertir, se suma de nuevo la deuda
                const revertedBalance = isOldCreditCard
                    ? (currentOldSource.amount ?? 0) + oldTx.amount
                    : (currentOldSource.amount ?? 0) - oldTx.amount;
                await tx
                    .update(accounts_schema_1.accounts)
                    .set({
                    amount: revertedBalance,
                    updatedAt: (0, drizzle_orm_1.sql) `datetime('now', '-3 hours')`,
                })
                    .where((0, drizzle_orm_1.eq)(accounts_schema_1.accounts.id, oldTx.accountID));
            }
            else if (oldTx.type === "Expense") {
                // En TC un gasto aumenta la deuda; al revertir, se resta la deuda
                const revertedBalance = isOldCreditCard
                    ? (currentOldSource.amount ?? 0) - oldTx.amount
                    : (currentOldSource.amount ?? 0) + oldTx.amount;
                await tx
                    .update(accounts_schema_1.accounts)
                    .set({
                    amount: revertedBalance,
                    updatedAt: (0, drizzle_orm_1.sql) `datetime('now', '-3 hours')`,
                })
                    .where((0, drizzle_orm_1.eq)(accounts_schema_1.accounts.id, oldTx.accountID));
            }
            else if (oldTx.type === "Transfer" && oldTx.toAccountID) {
                const currentOldDest = await tx
                    .select()
                    .from(accounts_schema_1.accounts)
                    .where((0, drizzle_orm_1.eq)(accounts_schema_1.accounts.id, oldTx.toAccountID))
                    .get();
                const isDestCreditCard = currentOldDest
                    ? isCreditCard(currentOldDest.type, currentOldDest.tag)
                    : false;
                const revertedSource = isOldCreditCard
                    ? (currentOldSource.amount ?? 0) - oldTx.amount
                    : (currentOldSource.amount ?? 0) + oldTx.amount;
                await tx
                    .update(accounts_schema_1.accounts)
                    .set({
                    amount: revertedSource,
                    updatedAt: (0, drizzle_orm_1.sql) `datetime('now', '-3 hours')`,
                })
                    .where((0, drizzle_orm_1.eq)(accounts_schema_1.accounts.id, oldTx.accountID));
                if (currentOldDest) {
                    const revertedDest = isDestCreditCard
                        ? (currentOldDest.amount ?? 0) + oldTx.amount
                        : (currentOldDest.amount ?? 0) - oldTx.amount;
                    await tx
                        .update(accounts_schema_1.accounts)
                        .set({
                        amount: revertedDest,
                        updatedAt: (0, drizzle_orm_1.sql) `datetime('now', '-3 hours')`,
                    })
                        .where((0, drizzle_orm_1.eq)(accounts_schema_1.accounts.id, oldTx.toAccountID));
                }
            }
            // 2. VALIDAR Y APLICAR NUEVA TRANSACCIÓN
            const newSourceAccount = await tx
                .select()
                .from(accounts_schema_1.accounts)
                .where((0, drizzle_orm_1.eq)(accounts_schema_1.accounts.id, targetAccountID))
                .get();
            if (!newSourceAccount) {
                throw new AppError_1.AppError("Cuenta origen no encontrada", 404);
            }
            if (newSourceAccount.status === "Inactive") {
                throw new AppError_1.AppError("No se pueden asociar transacciones a una cuenta inactiva", 400, "INACTIVE_ACCOUNT");
            }
            const isNewCreditCard = isCreditCard(newSourceAccount.type, newSourceAccount.tag);
            let newDestAccount = null;
            if (targetType === "Transfer" && targetToAccountID) {
                newDestAccount = await tx
                    .select()
                    .from(accounts_schema_1.accounts)
                    .where((0, drizzle_orm_1.eq)(accounts_schema_1.accounts.id, targetToAccountID))
                    .get();
                if (!newDestAccount) {
                    throw new AppError_1.AppError("Cuenta destino no encontrada", 404);
                }
                if (newDestAccount.status === "Inactive") {
                    throw new AppError_1.AppError("La cuenta destino seleccionada se encuentra inactiva", 400, "INACTIVE_ACCOUNT");
                }
            }
            if (targetType === "Expense" || targetType === "Transfer") {
                const currentBal = newSourceAccount.amount ?? 0;
                if (!isNewCreditCard && targetAmount > currentBal) {
                    throw new AppError_1.AppError("Saldo insuficiente en la cuenta origen", 400, "INSUFFICIENT_FUNDS");
                }
            }
            const updateInstallmentsCount = data.installments ?? 1;
            if (updateInstallmentsCount > 1) {
                if (!isNewCreditCard) {
                    throw new AppError_1.AppError("Solo se pueden registrar cuotas con tarjetas de crédito", 400, "CREDIT_CARD_REQUIRED");
                }
                if (targetType !== "Expense") {
                    throw new AppError_1.AppError("Las cuotas solo aplican para transacciones de tipo Egreso", 400, "EXPENSE_REQUIRED_FOR_INSTALLMENTS");
                }
                const installmentAmount = Math.floor(targetAmount / updateInstallmentsCount);
                const remainder = targetAmount - installmentAmount * updateInstallmentsCount;
                const baseDescription = (targetDescription || "").replace(/\s*\(Cuota \d+\/\d+\)\s*$/i, "").trim();
                // Actualizar la transacción actual como Cuota 1
                await tx
                    .update(transactions_schema_1.transactions)
                    .set({
                    type: targetType,
                    amount: installmentAmount + remainder,
                    accountID: targetAccountID,
                    toAccountID: null,
                    categoryID: targetCategoryID,
                    entityID: targetEntityID,
                    date: targetDate,
                    description: `${baseDescription} (Cuota 1/${updateInstallmentsCount})`,
                    updatedAt: (0, drizzle_orm_1.sql) `datetime('now', '-3 hours')`,
                })
                    .where((0, drizzle_orm_1.and)((0, drizzle_orm_1.eq)(transactions_schema_1.transactions.id, id), (0, drizzle_orm_1.eq)(transactions_schema_1.transactions.userID, userID)));
                // Generar e insertar las cuotas restantes
                const extraInstallments = [];
                for (let i = 2; i <= updateInstallmentsCount; i++) {
                    extraInstallments.push({
                        id: crypto_1.default.randomUUID(),
                        userID,
                        type: targetType,
                        amount: installmentAmount,
                        accountID: targetAccountID,
                        toAccountID: null,
                        categoryID: targetCategoryID,
                        entityID: targetEntityID,
                        date: addMonthsToDate(targetDate, i - 1),
                        description: `${baseDescription} (Cuota ${i}/${updateInstallmentsCount})`,
                        createdAt: (0, drizzle_orm_1.sql) `datetime('now', '-3 hours')`,
                        updatedAt: (0, drizzle_orm_1.sql) `datetime('now', '-3 hours')`,
                    });
                }
                if (extraInstallments.length > 0) {
                    await tx.insert(transactions_schema_1.transactions).values(extraInstallments);
                }
                // Actualizar deuda de la tarjeta con el monto total
                const newBalance = (newSourceAccount.amount ?? 0) + targetAmount;
                await tx
                    .update(accounts_schema_1.accounts)
                    .set({ amount: newBalance, updatedAt: (0, drizzle_orm_1.sql) `datetime('now', '-3 hours')` })
                    .where((0, drizzle_orm_1.eq)(accounts_schema_1.accounts.id, newSourceAccount.id));
            }
            else {
                // Actualización normal (1 cuota)
                await tx
                    .update(transactions_schema_1.transactions)
                    .set({
                    type: targetType,
                    amount: targetAmount,
                    accountID: targetAccountID,
                    toAccountID: targetToAccountID,
                    categoryID: targetCategoryID,
                    entityID: targetEntityID,
                    date: targetDate,
                    description: targetDescription,
                    updatedAt: (0, drizzle_orm_1.sql) `datetime('now', '-3 hours')`,
                })
                    .where((0, drizzle_orm_1.and)((0, drizzle_orm_1.eq)(transactions_schema_1.transactions.id, id), (0, drizzle_orm_1.eq)(transactions_schema_1.transactions.userID, userID)));
                if (targetType === "Income") {
                    const newBalance = isNewCreditCard
                        ? (newSourceAccount.amount ?? 0) - targetAmount
                        : (newSourceAccount.amount ?? 0) + targetAmount;
                    await tx
                        .update(accounts_schema_1.accounts)
                        .set({ amount: newBalance, updatedAt: (0, drizzle_orm_1.sql) `datetime('now', '-3 hours')` })
                        .where((0, drizzle_orm_1.eq)(accounts_schema_1.accounts.id, newSourceAccount.id));
                }
                else if (targetType === "Expense") {
                    const newBalance = isNewCreditCard
                        ? (newSourceAccount.amount ?? 0) + targetAmount
                        : (newSourceAccount.amount ?? 0) - targetAmount;
                    await tx
                        .update(accounts_schema_1.accounts)
                        .set({ amount: newBalance, updatedAt: (0, drizzle_orm_1.sql) `datetime('now', '-3 hours')` })
                        .where((0, drizzle_orm_1.eq)(accounts_schema_1.accounts.id, newSourceAccount.id));
                }
                else if (targetType === "Transfer" && newDestAccount) {
                    const isDestCreditCard = isCreditCard(newDestAccount.type, newDestAccount.tag);
                    const newSourceBalance = isNewCreditCard
                        ? (newSourceAccount.amount ?? 0) + targetAmount
                        : (newSourceAccount.amount ?? 0) - targetAmount;
                    const newDestBalance = isDestCreditCard
                        ? (newDestAccount.amount ?? 0) - targetAmount
                        : (newDestAccount.amount ?? 0) + targetAmount;
                    await tx
                        .update(accounts_schema_1.accounts)
                        .set({ amount: newSourceBalance, updatedAt: (0, drizzle_orm_1.sql) `datetime('now', '-3 hours')` })
                        .where((0, drizzle_orm_1.eq)(accounts_schema_1.accounts.id, newSourceAccount.id));
                    await tx
                        .update(accounts_schema_1.accounts)
                        .set({ amount: newDestBalance, updatedAt: (0, drizzle_orm_1.sql) `datetime('now', '-3 hours')` })
                        .where((0, drizzle_orm_1.eq)(accounts_schema_1.accounts.id, newDestAccount.id));
                }
            }
            // Si la transacción está vinculada a un movimiento de deuda, sincronizar el movimiento y recalcular el estado de la deuda
            const linkedMovements = await tx
                .select()
                .from(debts_schema_1.debtMovements)
                .where((0, drizzle_orm_1.eq)(debts_schema_1.debtMovements.transactionID, id))
                .all();
            for (const linked of linkedMovements) {
                await tx
                    .update(debts_schema_1.debtMovements)
                    .set({
                    amount: targetAmount,
                    date: targetDate,
                })
                    .where((0, drizzle_orm_1.eq)(debts_schema_1.debtMovements.id, linked.id));
                const debt = await tx
                    .select()
                    .from(debts_schema_1.debts)
                    .where((0, drizzle_orm_1.eq)(debts_schema_1.debts.id, linked.debtID))
                    .get();
                if (debt) {
                    const allMovements = await tx
                        .select()
                        .from(debts_schema_1.debtMovements)
                        .where((0, drizzle_orm_1.eq)(debts_schema_1.debtMovements.debtID, debt.id))
                        .all();
                    const totalCharges = allMovements
                        .filter((m) => m.type === "CHARGE")
                        .reduce((sum, m) => sum + m.amount, 0);
                    const totalPayments = allMovements
                        .filter((m) => m.type === "PAYMENT")
                        .reduce((sum, m) => sum + m.amount, 0);
                    const currentBalance = (debt.initialAmount ?? 0) + totalCharges - totalPayments;
                    const newStatus = currentBalance <= 0 ? "Settled" : "Pending";
                    await tx
                        .update(debts_schema_1.debts)
                        .set({
                        status: newStatus,
                        updatedAt: (0, drizzle_orm_1.sql) `datetime('now', '-3 hours')`,
                    })
                        .where((0, drizzle_orm_1.eq)(debts_schema_1.debts.id, debt.id));
                }
            }
        });
        return await exports.transactionService.getTransactionById(id, userID);
    },
    deleteTransaction: async (id, userID) => {
        const txToDelete = await exports.transactionService.getTransactionById(id, userID);
        await db_1.db.transaction(async (tx) => {
            // Si la transacción pertenece a un grupo de cuotas, revertir y eliminar todo el grupo atómicamente
            if (txToDelete.installmentGroupId) {
                // 1. Busca TODAS las transacciones que compartan ese mismo installmentGroupId
                const groupTransactions = await tx
                    .select()
                    .from(transactions_schema_1.transactions)
                    .where((0, drizzle_orm_1.and)((0, drizzle_orm_1.eq)(transactions_schema_1.transactions.installmentGroupId, txToDelete.installmentGroupId), (0, drizzle_orm_1.eq)(transactions_schema_1.transactions.userID, userID)))
                    .all();
                // 2. Suma el monto total de todas las cuotas del grupo
                const totalGroupAmount = groupTransactions.reduce((sum, t) => sum + t.amount, 0);
                // 3. Itera sobre TODAS las cuotas del grupo con status === 'paid'.
                // Contamos totalPaidAmount incluso si payingAccountID pasó a null (cuenta eliminada),
                // para no restar dos veces la deuda en la tarjeta de crédito.
                const paidInstallments = groupTransactions.filter((t) => t.status === "paid");
                let totalPaidAmount = 0;
                for (const paidInst of paidInstallments) {
                    totalPaidAmount += paidInst.amount;
                    if (!paidInst.payingAccountID) {
                        continue;
                    }
                    const payingAccount = await tx
                        .select()
                        .from(accounts_schema_1.accounts)
                        .where((0, drizzle_orm_1.eq)(accounts_schema_1.accounts.id, paidInst.payingAccountID))
                        .get();
                    if (payingAccount) {
                        const isPayingCC = isCreditCard(payingAccount.type, payingAccount.tag);
                        const restoredPayingBalance = isPayingCC
                            ? (payingAccount.amount ?? 0) - paidInst.amount
                            : (payingAccount.amount ?? 0) + paidInst.amount;
                        await tx
                            .update(accounts_schema_1.accounts)
                            .set({
                            amount: restoredPayingBalance,
                            updatedAt: (0, drizzle_orm_1.sql) `datetime('now', '-3 hours')`,
                        })
                            .where((0, drizzle_orm_1.eq)(accounts_schema_1.accounts.id, payingAccount.id));
                    }
                }
                // 4. Revierte el saldo total en la tarjeta de crédito
                // En TC: La compra original aumentó deuda en totalGroupAmount, y cada cuota pagada redujo deuda en paidInst.amount.
                // Al revertir: restaurar los pagos (+ totalPaidAmount deuda) y restar la compra original (- totalGroupAmount deuda).
                const sourceAccount = await tx
                    .select()
                    .from(accounts_schema_1.accounts)
                    .where((0, drizzle_orm_1.eq)(accounts_schema_1.accounts.id, txToDelete.accountID))
                    .get();
                if (sourceAccount) {
                    const isSourceCreditCard = isCreditCard(sourceAccount.type, sourceAccount.tag);
                    const restoredBalance = isSourceCreditCard
                        ? (sourceAccount.amount ?? 0) + totalPaidAmount - totalGroupAmount
                        : (sourceAccount.amount ?? 0) - totalPaidAmount + totalGroupAmount;
                    await tx
                        .update(accounts_schema_1.accounts)
                        .set({
                        amount: restoredBalance,
                        updatedAt: (0, drizzle_orm_1.sql) `datetime('now', '-3 hours')`,
                    })
                        .where((0, drizzle_orm_1.eq)(accounts_schema_1.accounts.id, sourceAccount.id));
                }
                // Revertir y eliminar movimientos de deuda vinculados si existieran
                const groupTxIds = groupTransactions.map((t) => t.id);
                if (groupTxIds.length > 0) {
                    const linkedMovements = await tx
                        .select()
                        .from(debts_schema_1.debtMovements)
                        .where((0, drizzle_orm_1.inArray)(debts_schema_1.debtMovements.transactionID, groupTxIds))
                        .all();
                    for (const linked of linkedMovements) {
                        await cleanupLinkedDebtMovement(tx, linked);
                        await tx
                            .delete(debts_schema_1.debtMovements)
                            .where((0, drizzle_orm_1.eq)(debts_schema_1.debtMovements.id, linked.id));
                        const debt = await tx
                            .select()
                            .from(debts_schema_1.debts)
                            .where((0, drizzle_orm_1.eq)(debts_schema_1.debts.id, linked.debtID))
                            .get();
                        if (debt) {
                            const allMovements = await tx
                                .select()
                                .from(debts_schema_1.debtMovements)
                                .where((0, drizzle_orm_1.eq)(debts_schema_1.debtMovements.debtID, debt.id))
                                .all();
                            const totalCharges = allMovements
                                .filter((m) => m.type === "CHARGE")
                                .reduce((sum, m) => sum + m.amount, 0);
                            const totalPayments = allMovements
                                .filter((m) => m.type === "PAYMENT")
                                .reduce((sum, m) => sum + m.amount, 0);
                            const currentBalance = (debt.initialAmount ?? 0) + totalCharges - totalPayments;
                            const newStatus = currentBalance <= 0 ? "Settled" : "Pending";
                            await tx
                                .update(debts_schema_1.debts)
                                .set({
                                status: newStatus,
                                updatedAt: (0, drizzle_orm_1.sql) `datetime('now', '-3 hours')`,
                            })
                                .where((0, drizzle_orm_1.eq)(debts_schema_1.debts.id, debt.id));
                        }
                    }
                }
                // 4. Elimina todas las transacciones del grupo dentro del mismo bloque db.transaction()
                await tx
                    .delete(transactions_schema_1.transactions)
                    .where((0, drizzle_orm_1.and)((0, drizzle_orm_1.eq)(transactions_schema_1.transactions.installmentGroupId, txToDelete.installmentGroupId), (0, drizzle_orm_1.eq)(transactions_schema_1.transactions.userID, userID)));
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
                        .from(accounts_schema_1.accounts)
                        .where((0, drizzle_orm_1.eq)(accounts_schema_1.accounts.id, txToDelete.payingAccountID))
                        .get();
                    if (payingAccount) {
                        const isPayingCC = isCreditCard(payingAccount.type, payingAccount.tag);
                        const restoredPayingBalance = isPayingCC
                            ? (payingAccount.amount ?? 0) - txToDelete.amount
                            : (payingAccount.amount ?? 0) + txToDelete.amount;
                        await tx
                            .update(accounts_schema_1.accounts)
                            .set({
                            amount: restoredPayingBalance,
                            updatedAt: (0, drizzle_orm_1.sql) `datetime('now', '-3 hours')`,
                        })
                            .where((0, drizzle_orm_1.eq)(accounts_schema_1.accounts.id, payingAccount.id));
                    }
                }
            }
            else {
                const sourceAccount = await tx
                    .select()
                    .from(accounts_schema_1.accounts)
                    .where((0, drizzle_orm_1.eq)(accounts_schema_1.accounts.id, txToDelete.accountID))
                    .get();
                if (sourceAccount) {
                    const isSourceCreditCard = isCreditCard(sourceAccount.type, sourceAccount.tag);
                    if (txToDelete.type === "Income") {
                        const restoredBalance = isSourceCreditCard
                            ? (sourceAccount.amount ?? 0) + txToDelete.amount
                            : (sourceAccount.amount ?? 0) - txToDelete.amount;
                        await tx
                            .update(accounts_schema_1.accounts)
                            .set({
                            amount: restoredBalance,
                            updatedAt: (0, drizzle_orm_1.sql) `datetime('now', '-3 hours')`,
                        })
                            .where((0, drizzle_orm_1.eq)(accounts_schema_1.accounts.id, sourceAccount.id));
                    }
                    else if (txToDelete.type === "Expense") {
                        const restoredBalance = isSourceCreditCard
                            ? (sourceAccount.amount ?? 0) - txToDelete.amount
                            : (sourceAccount.amount ?? 0) + txToDelete.amount;
                        await tx
                            .update(accounts_schema_1.accounts)
                            .set({
                            amount: restoredBalance,
                            updatedAt: (0, drizzle_orm_1.sql) `datetime('now', '-3 hours')`,
                        })
                            .where((0, drizzle_orm_1.eq)(accounts_schema_1.accounts.id, sourceAccount.id));
                    }
                    else if (txToDelete.type === "Transfer" && txToDelete.toAccountID) {
                        const destAccount = await tx
                            .select()
                            .from(accounts_schema_1.accounts)
                            .where((0, drizzle_orm_1.eq)(accounts_schema_1.accounts.id, txToDelete.toAccountID))
                            .get();
                        const isDestCreditCard = destAccount
                            ? isCreditCard(destAccount.type, destAccount.tag)
                            : false;
                        const restoredSource = isSourceCreditCard
                            ? (sourceAccount.amount ?? 0) - txToDelete.amount
                            : (sourceAccount.amount ?? 0) + txToDelete.amount;
                        await tx
                            .update(accounts_schema_1.accounts)
                            .set({
                            amount: restoredSource,
                            updatedAt: (0, drizzle_orm_1.sql) `datetime('now', '-3 hours')`,
                        })
                            .where((0, drizzle_orm_1.eq)(accounts_schema_1.accounts.id, sourceAccount.id));
                        if (destAccount) {
                            const restoredDest = isDestCreditCard
                                ? (destAccount.amount ?? 0) + txToDelete.amount
                                : (destAccount.amount ?? 0) - txToDelete.amount;
                            await tx
                                .update(accounts_schema_1.accounts)
                                .set({
                                amount: restoredDest,
                                updatedAt: (0, drizzle_orm_1.sql) `datetime('now', '-3 hours')`,
                            })
                                .where((0, drizzle_orm_1.eq)(accounts_schema_1.accounts.id, destAccount.id));
                        }
                    }
                }
            }
            // Revertir y eliminar movimiento de deuda vinculado si existía
            const linkedMovements = await tx
                .select()
                .from(debts_schema_1.debtMovements)
                .where((0, drizzle_orm_1.eq)(debts_schema_1.debtMovements.transactionID, id))
                .all();
            for (const linked of linkedMovements) {
                await cleanupLinkedDebtMovement(tx, linked);
                await tx
                    .delete(debts_schema_1.debtMovements)
                    .where((0, drizzle_orm_1.eq)(debts_schema_1.debtMovements.id, linked.id));
                const debt = await tx
                    .select()
                    .from(debts_schema_1.debts)
                    .where((0, drizzle_orm_1.eq)(debts_schema_1.debts.id, linked.debtID))
                    .get();
                if (debt) {
                    const allMovements = await tx
                        .select()
                        .from(debts_schema_1.debtMovements)
                        .where((0, drizzle_orm_1.eq)(debts_schema_1.debtMovements.debtID, debt.id))
                        .all();
                    const totalCharges = allMovements
                        .filter((m) => m.type === "CHARGE")
                        .reduce((sum, m) => sum + m.amount, 0);
                    const totalPayments = allMovements
                        .filter((m) => m.type === "PAYMENT")
                        .reduce((sum, m) => sum + m.amount, 0);
                    const currentBalance = (debt.initialAmount ?? 0) + totalCharges - totalPayments;
                    const newStatus = currentBalance <= 0 ? "Settled" : "Pending";
                    await tx
                        .update(debts_schema_1.debts)
                        .set({
                        status: newStatus,
                        updatedAt: (0, drizzle_orm_1.sql) `datetime('now', '-3 hours')`,
                    })
                        .where((0, drizzle_orm_1.eq)(debts_schema_1.debts.id, debt.id));
                }
            }
            await tx
                .delete(transactions_schema_1.transactions)
                .where((0, drizzle_orm_1.and)((0, drizzle_orm_1.eq)(transactions_schema_1.transactions.id, id), (0, drizzle_orm_1.eq)(transactions_schema_1.transactions.userID, userID)));
        });
    },
    payInstallment: async (transactionId, accountId, userId, extraFeeAmount = 0) => {
        const safeExtraFee = normalizeExtraFee(extraFeeAmount);
        return await db_1.db.transaction(async (tx) => {
            // 1. Busca la cuota por ID y valida que exista, pertenezca al usuario y status === 'pending'
            const installment = await tx
                .select()
                .from(transactions_schema_1.transactions)
                .where((0, drizzle_orm_1.and)((0, drizzle_orm_1.eq)(transactions_schema_1.transactions.id, transactionId), (0, drizzle_orm_1.eq)(transactions_schema_1.transactions.userID, userId)))
                .get();
            if (!installment) {
                throw new AppError_1.AppError("Cuota no encontrada", 404, "TRANSACTION_NOT_FOUND");
            }
            if (installment.status !== "pending") {
                throw new AppError_1.AppError("La cuota no se encuentra pendiente de pago", 400, "INVALID_INSTALLMENT_STATUS");
            }
            // 2. Busca la cuenta de pago (accountId). Valida existencia, activo y pertenencia
            const payingAccount = await tx
                .select()
                .from(accounts_schema_1.accounts)
                .where((0, drizzle_orm_1.and)((0, drizzle_orm_1.eq)(accounts_schema_1.accounts.id, accountId), (0, drizzle_orm_1.eq)(accounts_schema_1.accounts.userID, userId)))
                .get();
            if (!payingAccount) {
                throw new AppError_1.AppError("Cuenta de pago no encontrada", 404, "ACCOUNT_NOT_FOUND");
            }
            if (payingAccount.status !== "Active") {
                throw new AppError_1.AppError("No se pueden registrar pagos con una cuenta inactiva", 400, "INACTIVE_ACCOUNT");
            }
            if (payingAccount.id === installment.accountID) {
                throw new AppError_1.AppError("No puedes pagar la cuota utilizando la misma tarjeta de crédito", 400, "SAME_ACCOUNT_PAYMENT");
            }
            // 3. No permitir pagar cuotas utilizando otra tarjeta de crédito y validar saldo suficiente
            const isPayingCard = isCreditCard(payingAccount.type, payingAccount.tag);
            if (isPayingCard) {
                throw new AppError_1.AppError("No puedes pagar una cuota utilizando una tarjeta de crédito. Selecciona una cuenta bancaria, billetera o efectivo.", 400, "CREDIT_CARD_PAYING_ACCOUNT_NOT_ALLOWED");
            }
            const totalDebit = installment.amount + safeExtraFee;
            if ((payingAccount.amount ?? 0) < totalDebit) {
                throw new AppError_1.AppError("Saldo insuficiente en la cuenta de pago", 400, "INSUFFICIENT_FUNDS");
            }
            // 4. Buscar tarjeta de crédito asociada a la cuota
            const ccAccount = await tx
                .select()
                .from(accounts_schema_1.accounts)
                .where((0, drizzle_orm_1.and)((0, drizzle_orm_1.eq)(accounts_schema_1.accounts.id, installment.accountID), (0, drizzle_orm_1.eq)(accounts_schema_1.accounts.userID, userId)))
                .get();
            if (!ccAccount) {
                throw new AppError_1.AppError("Tarjeta de crédito asociada a la cuota no encontrada", 404, "ACCOUNT_NOT_FOUND");
            }
            // 5. Claim atómico para evitar doble pago concurrente
            const claimed = await tx
                .update(transactions_schema_1.transactions)
                .set({
                status: "paid",
                payingAccountID: payingAccount.id,
                updatedAt: (0, drizzle_orm_1.sql) `datetime('now', '-3 hours')`,
            })
                .where((0, drizzle_orm_1.and)((0, drizzle_orm_1.eq)(transactions_schema_1.transactions.id, installment.id), (0, drizzle_orm_1.eq)(transactions_schema_1.transactions.userID, userId), (0, drizzle_orm_1.eq)(transactions_schema_1.transactions.status, "pending")))
                .returning({ id: transactions_schema_1.transactions.id });
            if (claimed.length === 0) {
                throw new AppError_1.AppError("La cuota ya no se encuentra pendiente de pago", 400, "INVALID_INSTALLMENT_STATUS");
            }
            // 6. Resta el total debitado (cuota + mantenimiento/impuestos) al saldo de la cuenta de pago
            const newPayingBalance = (payingAccount.amount ?? 0) - totalDebit;
            await tx
                .update(accounts_schema_1.accounts)
                .set({
                amount: newPayingBalance,
                updatedAt: (0, drizzle_orm_1.sql) `datetime('now', '-3 hours')`,
            })
                .where((0, drizzle_orm_1.eq)(accounts_schema_1.accounts.id, payingAccount.id));
            // 7. Resta solo el monto de la cuota a la deuda de la tarjeta de crédito (liberando límite disponible)
            const newCcBalance = (ccAccount.amount ?? 0) - installment.amount;
            await tx
                .update(accounts_schema_1.accounts)
                .set({
                amount: newCcBalance,
                updatedAt: (0, drizzle_orm_1.sql) `datetime('now', '-3 hours')`,
            })
                .where((0, drizzle_orm_1.eq)(accounts_schema_1.accounts.id, ccAccount.id));
            // 8. Si hubo mantenimiento/impuestos del resumen, registrar el egreso en la cuenta de pago
            if (safeExtraFee > 0) {
                const cardLabel = ccAccount.bank
                    ? `${ccAccount.bank} - ${ccAccount.name}`
                    : ccAccount.name;
                await tx.insert(transactions_schema_1.transactions).values({
                    id: crypto_1.default.randomUUID(),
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
                    createdAt: (0, drizzle_orm_1.sql) `datetime('now', '-3 hours')`,
                    updatedAt: (0, drizzle_orm_1.sql) `datetime('now', '-3 hours')`,
                });
            }
            // 9. Retorna la cuota original actualizada
            const updatedRow = await tx
                .select({
                transaction: transactions_schema_1.transactions,
                account: accounts_schema_1.accounts,
                toAccount: toAccounts,
                payingAccount: payingAccounts,
                category: categories_schema_1.categories,
                entity: entities_schema_1.entities,
            })
                .from(transactions_schema_1.transactions)
                .leftJoin(accounts_schema_1.accounts, (0, drizzle_orm_1.eq)(transactions_schema_1.transactions.accountID, accounts_schema_1.accounts.id))
                .leftJoin(toAccounts, (0, drizzle_orm_1.eq)(transactions_schema_1.transactions.toAccountID, toAccounts.id))
                .leftJoin(payingAccounts, (0, drizzle_orm_1.eq)(transactions_schema_1.transactions.payingAccountID, payingAccounts.id))
                .leftJoin(categories_schema_1.categories, (0, drizzle_orm_1.eq)(transactions_schema_1.transactions.categoryID, categories_schema_1.categories.id))
                .leftJoin(entities_schema_1.entities, (0, drizzle_orm_1.eq)(transactions_schema_1.transactions.entityID, entities_schema_1.entities.id))
                .where((0, drizzle_orm_1.eq)(transactions_schema_1.transactions.id, installment.id))
                .get();
            if (!updatedRow) {
                throw new AppError_1.AppError("Error al recuperar la cuota actualizada", 500, "INSTALLMENT_UPDATE_FAILED");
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
    payInstallmentsBatch: async (transactionIds, accountId, userId, extraFeeAmount = 0) => {
        const safeExtraFee = normalizeExtraFee(extraFeeAmount);
        const uniqueIds = Array.from(new Set(transactionIds));
        if (uniqueIds.length === 0) {
            throw new AppError_1.AppError("Debe seleccionar al menos una cuota", 400, "EMPTY_BATCH");
        }
        return await db_1.db.transaction(async (tx) => {
            // 1. Load and verify ownership + pending status for every installment in the batch
            const rows = await tx
                .select()
                .from(transactions_schema_1.transactions)
                .where((0, drizzle_orm_1.and)((0, drizzle_orm_1.inArray)(transactions_schema_1.transactions.id, uniqueIds), (0, drizzle_orm_1.eq)(transactions_schema_1.transactions.userID, userId)))
                .all();
            if (rows.length !== uniqueIds.length) {
                throw new AppError_1.AppError("Una o más cuotas no fueron encontradas", 404, "TRANSACTION_NOT_FOUND");
            }
            for (const inst of rows) {
                if (inst.status !== "pending") {
                    throw new AppError_1.AppError("Una o más cuotas ya no se encuentran pendientes de pago", 400, "INVALID_INSTALLMENT_STATUS");
                }
            }
            // 2. Validate paying account existence, status, type, and total funds upfront
            const payingAccount = await tx
                .select()
                .from(accounts_schema_1.accounts)
                .where((0, drizzle_orm_1.and)((0, drizzle_orm_1.eq)(accounts_schema_1.accounts.id, accountId), (0, drizzle_orm_1.eq)(accounts_schema_1.accounts.userID, userId)))
                .get();
            if (!payingAccount) {
                throw new AppError_1.AppError("Cuenta de pago no encontrada", 404, "ACCOUNT_NOT_FOUND");
            }
            if (payingAccount.status !== "Active") {
                throw new AppError_1.AppError("No se pueden registrar pagos con una cuenta inactiva", 400, "INACTIVE_ACCOUNT");
            }
            if (isCreditCard(payingAccount.type, payingAccount.tag)) {
                throw new AppError_1.AppError("No puedes pagar cuotas utilizando una tarjeta de crédito. Selecciona una cuenta bancaria, billetera o efectivo.", 400, "CREDIT_CARD_PAYING_ACCOUNT_NOT_ALLOWED");
            }
            let totalAmount = 0;
            const totalsByCard = new Map();
            for (const inst of rows) {
                if (inst.accountID === payingAccount.id) {
                    throw new AppError_1.AppError("No puedes pagar las cuotas utilizando la misma tarjeta de crédito", 400, "SAME_ACCOUNT_PAYMENT");
                }
                totalAmount += inst.amount;
                totalsByCard.set(inst.accountID, (totalsByCard.get(inst.accountID) ?? 0) + inst.amount);
            }
            const totalDebited = totalAmount + safeExtraFee;
            if ((payingAccount.amount ?? 0) < totalDebited) {
                throw new AppError_1.AppError("Saldo insuficiente en la cuenta de pago para cubrir el total del resumen", 400, "INSUFFICIENT_FUNDS");
            }
            // 3. Verify all associated credit card accounts exist and belong to the user
            const ccAccountIds = Array.from(totalsByCard.keys());
            const ccAccounts = await tx
                .select()
                .from(accounts_schema_1.accounts)
                .where((0, drizzle_orm_1.and)((0, drizzle_orm_1.inArray)(accounts_schema_1.accounts.id, ccAccountIds), (0, drizzle_orm_1.eq)(accounts_schema_1.accounts.userID, userId)))
                .all();
            if (ccAccounts.length !== ccAccountIds.length) {
                throw new AppError_1.AppError("Tarjeta de crédito asociada a las cuotas no encontrada", 404, "ACCOUNT_NOT_FOUND");
            }
            // 4. Atomic claim: transition every installment from pending -> paid in one statement
            const claimed = await tx
                .update(transactions_schema_1.transactions)
                .set({
                status: "paid",
                payingAccountID: payingAccount.id,
                updatedAt: (0, drizzle_orm_1.sql) `datetime('now', '-3 hours')`,
            })
                .where((0, drizzle_orm_1.and)((0, drizzle_orm_1.inArray)(transactions_schema_1.transactions.id, uniqueIds), (0, drizzle_orm_1.eq)(transactions_schema_1.transactions.userID, userId), (0, drizzle_orm_1.eq)(transactions_schema_1.transactions.status, "pending")))
                .returning({ id: transactions_schema_1.transactions.id });
            if (claimed.length !== uniqueIds.length) {
                throw new AppError_1.AppError("Una o más cuotas ya fueron pagadas en otro proceso", 400, "INVALID_INSTALLMENT_STATUS");
            }
            // 5. Deduct total statement debit (installments + optional maintenance/taxes) from paying account
            await tx
                .update(accounts_schema_1.accounts)
                .set({
                amount: (payingAccount.amount ?? 0) - totalDebited,
                updatedAt: (0, drizzle_orm_1.sql) `datetime('now', '-3 hours')`,
            })
                .where((0, drizzle_orm_1.eq)(accounts_schema_1.accounts.id, payingAccount.id));
            // 6. Deduct only each card's installment total from its credit card balance
            for (const ccAcc of ccAccounts) {
                const cardTotal = totalsByCard.get(ccAcc.id) ?? 0;
                await tx
                    .update(accounts_schema_1.accounts)
                    .set({
                    amount: (ccAcc.amount ?? 0) - cardTotal,
                    updatedAt: (0, drizzle_orm_1.sql) `datetime('now', '-3 hours')`,
                })
                    .where((0, drizzle_orm_1.eq)(accounts_schema_1.accounts.id, ccAcc.id));
            }
            // 7. Record optional statement maintenance/taxes as a completed Expense on the paying account
            if (safeExtraFee > 0) {
                const primaryCard = ccAccounts[0];
                const cardLabel = ccAccounts.length === 1 && primaryCard
                    ? primaryCard.bank
                        ? `${primaryCard.bank} - ${primaryCard.name}`
                        : primaryCard.name
                    : "Tarjetas de crédito";
                await tx.insert(transactions_schema_1.transactions).values({
                    id: crypto_1.default.randomUUID(),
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
                    createdAt: (0, drizzle_orm_1.sql) `datetime('now', '-3 hours')`,
                    updatedAt: (0, drizzle_orm_1.sql) `datetime('now', '-3 hours')`,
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
    unpayInstallment: async (transactionId, userId) => {
        return await db_1.db.transaction(async (tx) => {
            // 1. Busca la transacción por transactionId y userId. Valida que exista y que su estado sea estrictamente status === 'paid'.
            const installment = await tx
                .select()
                .from(transactions_schema_1.transactions)
                .where((0, drizzle_orm_1.and)((0, drizzle_orm_1.eq)(transactions_schema_1.transactions.id, transactionId), (0, drizzle_orm_1.eq)(transactions_schema_1.transactions.userID, userId)))
                .get();
            if (!installment) {
                throw new AppError_1.AppError("Cuota no encontrada", 404, "TRANSACTION_NOT_FOUND");
            }
            if (installment.status !== "paid") {
                throw new AppError_1.AppError("La cuota no se encuentra en estado pagada", 400, "INVALID_INSTALLMENT_STATUS");
            }
            // 2. Si tiene una cuenta pagadora asociada (payingAccountID):
            // Busca la cuenta pagadora y le devuelve el dinero.
            if (installment.payingAccountID) {
                const payingAccount = await tx
                    .select()
                    .from(accounts_schema_1.accounts)
                    .where((0, drizzle_orm_1.and)((0, drizzle_orm_1.eq)(accounts_schema_1.accounts.id, installment.payingAccountID), (0, drizzle_orm_1.eq)(accounts_schema_1.accounts.userID, userId)))
                    .get();
                if (payingAccount) {
                    const isPayingCard = isCreditCard(payingAccount.type, payingAccount.tag);
                    const restoredPayingBalance = isPayingCard
                        ? (payingAccount.amount ?? 0) - installment.amount
                        : (payingAccount.amount ?? 0) + installment.amount;
                    await tx
                        .update(accounts_schema_1.accounts)
                        .set({
                        amount: restoredPayingBalance,
                        updatedAt: (0, drizzle_orm_1.sql) `datetime('now', '-3 hours')`,
                    })
                        .where((0, drizzle_orm_1.eq)(accounts_schema_1.accounts.id, payingAccount.id));
                }
            }
            // 3. Busca la tarjeta de crédito de la compra (installment.accountID).
            // Vuelve a cargar la deuda a la tarjeta de crédito (vuelve a ocupar el cupo/límite).
            const ccAccount = await tx
                .select()
                .from(accounts_schema_1.accounts)
                .where((0, drizzle_orm_1.eq)(accounts_schema_1.accounts.id, installment.accountID))
                .get();
            if (ccAccount) {
                const isCc = isCreditCard(ccAccount.type, ccAccount.tag);
                const newCcBalance = isCc
                    ? (ccAccount.amount ?? 0) + installment.amount
                    : (ccAccount.amount ?? 0) - installment.amount;
                await tx
                    .update(accounts_schema_1.accounts)
                    .set({
                    amount: newCcBalance,
                    updatedAt: (0, drizzle_orm_1.sql) `datetime('now', '-3 hours')`,
                })
                    .where((0, drizzle_orm_1.eq)(accounts_schema_1.accounts.id, ccAccount.id));
            }
            // 4. Actualiza la transacción: status: 'pending', payingAccountID: null
            await tx
                .update(transactions_schema_1.transactions)
                .set({
                status: "pending",
                payingAccountID: null,
                updatedAt: (0, drizzle_orm_1.sql) `datetime('now', '-3 hours')`,
            })
                .where((0, drizzle_orm_1.eq)(transactions_schema_1.transactions.id, installment.id));
            // 5. Retorna la transacción actualizada
            const updatedRow = await tx
                .select({
                transaction: transactions_schema_1.transactions,
                account: accounts_schema_1.accounts,
                toAccount: toAccounts,
                payingAccount: payingAccounts,
                category: categories_schema_1.categories,
                entity: entities_schema_1.entities,
            })
                .from(transactions_schema_1.transactions)
                .leftJoin(accounts_schema_1.accounts, (0, drizzle_orm_1.eq)(transactions_schema_1.transactions.accountID, accounts_schema_1.accounts.id))
                .leftJoin(toAccounts, (0, drizzle_orm_1.eq)(transactions_schema_1.transactions.toAccountID, toAccounts.id))
                .leftJoin(payingAccounts, (0, drizzle_orm_1.eq)(transactions_schema_1.transactions.payingAccountID, payingAccounts.id))
                .leftJoin(categories_schema_1.categories, (0, drizzle_orm_1.eq)(transactions_schema_1.transactions.categoryID, categories_schema_1.categories.id))
                .leftJoin(entities_schema_1.entities, (0, drizzle_orm_1.eq)(transactions_schema_1.transactions.entityID, entities_schema_1.entities.id))
                .where((0, drizzle_orm_1.eq)(transactions_schema_1.transactions.id, installment.id))
                .get();
            if (!updatedRow) {
                throw new AppError_1.AppError("Error al recuperar la cuota actualizada", 500, "INSTALLMENT_UPDATE_FAILED");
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
    getPendingInstallments: async (userId, month, year) => {
        const conditions = [
            (0, drizzle_orm_1.eq)(transactions_schema_1.transactions.userID, userId),
            (0, drizzle_orm_1.eq)(transactions_schema_1.transactions.status, "pending"),
        ];
        if (year && month) {
            const formattedMonth = String(month).padStart(2, "0");
            conditions.push((0, drizzle_orm_1.like)(transactions_schema_1.transactions.date, `${year}-${formattedMonth}%`));
        }
        else if (year) {
            conditions.push((0, drizzle_orm_1.like)(transactions_schema_1.transactions.date, `${year}-%`));
        }
        const rows = await db_1.db
            .select({
            transaction: transactions_schema_1.transactions,
            account: accounts_schema_1.accounts,
            toAccount: toAccounts,
            payingAccount: payingAccounts,
            category: categories_schema_1.categories,
            entity: entities_schema_1.entities,
        })
            .from(transactions_schema_1.transactions)
            .leftJoin(accounts_schema_1.accounts, (0, drizzle_orm_1.eq)(transactions_schema_1.transactions.accountID, accounts_schema_1.accounts.id))
            .leftJoin(toAccounts, (0, drizzle_orm_1.eq)(transactions_schema_1.transactions.toAccountID, toAccounts.id))
            .leftJoin(payingAccounts, (0, drizzle_orm_1.eq)(transactions_schema_1.transactions.payingAccountID, payingAccounts.id))
            .leftJoin(categories_schema_1.categories, (0, drizzle_orm_1.eq)(transactions_schema_1.transactions.categoryID, categories_schema_1.categories.id))
            .leftJoin(entities_schema_1.entities, (0, drizzle_orm_1.eq)(transactions_schema_1.transactions.entityID, entities_schema_1.entities.id))
            .where((0, drizzle_orm_1.and)(...conditions))
            .orderBy(transactions_schema_1.transactions.date, transactions_schema_1.transactions.createdAt);
        return rows.map((r) => ({
            ...r.transaction,
            account: r.account?.id ? r.account : null,
            toAccount: r.toAccount?.id ? r.toAccount : null,
            payingAccount: r.payingAccount?.id ? r.payingAccount : null,
            category: r.category?.id ? r.category : null,
            entity: r.entity?.id ? r.entity : null,
        }));
    },
    updateTransactionCategory: async (id, userID, categoryID) => {
        const oldTx = await exports.transactionService.getTransactionById(id, userID);
        if (oldTx.type === "Transfer") {
            throw new AppError_1.AppError("Las transferencias no llevan categoría", 400, "INVALID_TRANSACTION_TYPE");
        }
        const finalCategoryID = categoryID && categoryID.trim() !== "" ? categoryID : null;
        if (finalCategoryID) {
            const cat = await categories_service_1.categoryService.getCategoryById(finalCategoryID, userID);
            if (cat.status === "Inactive") {
                throw new AppError_1.AppError("No se pueden registrar transacciones con una categoría inactiva", 400, "INACTIVE_CATEGORY");
            }
        }
        if (oldTx.installmentGroupId) {
            await db_1.db
                .update(transactions_schema_1.transactions)
                .set({
                categoryID: finalCategoryID,
                updatedAt: (0, drizzle_orm_1.sql) `datetime('now', '-3 hours')`,
            })
                .where((0, drizzle_orm_1.and)((0, drizzle_orm_1.eq)(transactions_schema_1.transactions.installmentGroupId, oldTx.installmentGroupId), (0, drizzle_orm_1.eq)(transactions_schema_1.transactions.userID, userID)));
        }
        else {
            await db_1.db
                .update(transactions_schema_1.transactions)
                .set({
                categoryID: finalCategoryID,
                updatedAt: (0, drizzle_orm_1.sql) `datetime('now', '-3 hours')`,
            })
                .where((0, drizzle_orm_1.and)((0, drizzle_orm_1.eq)(transactions_schema_1.transactions.id, id), (0, drizzle_orm_1.eq)(transactions_schema_1.transactions.userID, userID)));
        }
        return await exports.transactionService.getTransactionById(id, userID);
    },
};
