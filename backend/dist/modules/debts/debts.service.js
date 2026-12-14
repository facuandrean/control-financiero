"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.debtService = void 0;
const db_1 = require("../../core/db/db");
const debts_schema_1 = require("./debts.schema");
const entities_schema_1 = require("../entities/entities.schema");
const accounts_schema_1 = require("../accounts/accounts.schema");
const transactions_schema_1 = require("../transactions/transactions.schema");
const AppError_1 = require("../../core/utils/AppError");
const drizzle_orm_1 = require("drizzle-orm");
const crypto_1 = __importDefault(require("crypto"));
const entities_service_1 = require("../entities/entities.service");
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
const revertDebtLinkedTransaction = async (tx, txRecord) => {
    // If a credit-card expense linked to this debt movement was already paid,
    // refund the paying account (if still present) and do NOT double-subtract from the card.
    if (txRecord.status === "paid") {
        if (txRecord.payingAccountID) {
            const payingAccount = await tx
                .select()
                .from(accounts_schema_1.accounts)
                .where((0, drizzle_orm_1.eq)(accounts_schema_1.accounts.id, txRecord.payingAccountID))
                .get();
            if (payingAccount) {
                const isPayingCC = isCreditCard(payingAccount.type, payingAccount.tag);
                const restoredPayingBalance = isPayingCC
                    ? (payingAccount.amount ?? 0) - txRecord.amount
                    : (payingAccount.amount ?? 0) + txRecord.amount;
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
        const acc = await tx
            .select()
            .from(accounts_schema_1.accounts)
            .where((0, drizzle_orm_1.eq)(accounts_schema_1.accounts.id, txRecord.accountID))
            .get();
        if (acc) {
            const isCard = isCreditCard(acc.type, acc.tag);
            const restoredBalance = isCard
                ? txRecord.type === "Expense"
                    ? (acc.amount ?? 0) - txRecord.amount
                    : (acc.amount ?? 0) + txRecord.amount
                : txRecord.type === "Expense"
                    ? (acc.amount ?? 0) + txRecord.amount
                    : (acc.amount ?? 0) - txRecord.amount;
            await tx
                .update(accounts_schema_1.accounts)
                .set({ amount: restoredBalance, updatedAt: (0, drizzle_orm_1.sql) `datetime('now', '-3 hours')` })
                .where((0, drizzle_orm_1.eq)(accounts_schema_1.accounts.id, acc.id));
        }
    }
    await tx.delete(transactions_schema_1.transactions).where((0, drizzle_orm_1.eq)(transactions_schema_1.transactions.id, txRecord.id));
};
const addMonthsToDate = (baseDateStr, monthsToAdd) => {
    const clean = baseDateStr.split(/[T ]/)[0];
    if (monthsToAdd === 0)
        return clean;
    const [yearStr, monthStr, dayStr] = clean.split("-");
    const year = parseInt(yearStr, 10);
    const month = parseInt(monthStr, 10) - 1;
    const day = parseInt(dayStr, 10);
    const targetDate = new Date(year, month + monthsToAdd, day);
    const expectedMonth = (((month + monthsToAdd) % 12) + 12) % 12;
    if (targetDate.getMonth() !== expectedMonth) {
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
const buildDebtInstallmentRows = (params) => {
    const { debtID, totalAmount, installmentsCount, baseDescription, firstDueDate, chargeMovementID, } = params;
    const planGroupId = crypto_1.default.randomUUID();
    const baseInstallmentAmount = Math.floor(totalAmount / installmentsCount);
    const remainder = totalAmount - baseInstallmentAmount * installmentsCount;
    const cleanBaseDesc = baseDescription.trim() || "Cuota";
    const rows = [];
    for (let i = 1; i <= installmentsCount; i++) {
        rows.push({
            id: crypto_1.default.randomUUID(),
            debtID,
            planGroupId,
            installmentNumber: i,
            totalInstallments: installmentsCount,
            amount: i === 1 ? baseInstallmentAmount + remainder : baseInstallmentAmount,
            description: `${cleanBaseDesc} (Cuota ${i}/${installmentsCount})`,
            dueDate: addMonthsToDate(firstDueDate, i - 1),
            status: "pending",
            chargeMovementID,
            paymentMovementID: null,
            createdAt: (0, drizzle_orm_1.sql) `datetime('now', '-3 hours')`,
            updatedAt: (0, drizzle_orm_1.sql) `datetime('now', '-3 hours')`,
        });
    }
    return rows;
};
const recalculateDebtBalanceAndStatus = async (tx, debtID, initialAmount) => {
    const allMovements = await tx
        .select()
        .from(debts_schema_1.debtMovements)
        .where((0, drizzle_orm_1.eq)(debts_schema_1.debtMovements.debtID, debtID))
        .all();
    const totalCharges = allMovements
        .filter((m) => m.type === "CHARGE")
        .reduce((sum, m) => sum + m.amount, 0);
    const totalPayments = allMovements
        .filter((m) => m.type === "PAYMENT")
        .reduce((sum, m) => sum + m.amount, 0);
    const balance = initialAmount + totalCharges - totalPayments;
    const status = balance <= 0 ? "Settled" : "Pending";
    await tx
        .update(debts_schema_1.debts)
        .set({
        status,
        updatedAt: (0, drizzle_orm_1.sql) `datetime('now', '-3 hours')`,
    })
        .where((0, drizzle_orm_1.eq)(debts_schema_1.debts.id, debtID));
    return { balance, totalCharges, totalPayments, status };
};
exports.debtService = {
    createDebt: async (data) => {
        // 1. Verificar que la entidad pertenezca al usuario y esté activa
        const entity = await entities_service_1.entityService.getEntityById(data.entityID, data.userID);
        if (entity.status === "Inactive") {
            throw new AppError_1.AppError("No se puede registrar una deuda con una entidad inactiva", 400, "INACTIVE_ENTITY");
        }
        // 2. Verificar si ya existe una deuda Pending para esa entityID y type
        const existingDebt = await db_1.db
            .select()
            .from(debts_schema_1.debts)
            .where((0, drizzle_orm_1.and)((0, drizzle_orm_1.eq)(debts_schema_1.debts.userID, data.userID), (0, drizzle_orm_1.eq)(debts_schema_1.debts.entityID, data.entityID), (0, drizzle_orm_1.eq)(debts_schema_1.debts.type, data.type), (0, drizzle_orm_1.eq)(debts_schema_1.debts.status, "Pending")))
            .get();
        if (existingDebt) {
            throw new AppError_1.AppError("Ya existe una cuenta pendiente con esta persona para este tipo de deuda", 400, "DEBT_ALREADY_EXISTS");
        }
        const initialAmount = data.initialAmount ?? 0;
        const installmentsCount = data.installments ?? 1;
        if (installmentsCount > 1 && initialAmount < installmentsCount) {
            throw new AppError_1.AppError("El monto inicial debe ser al menos igual a la cantidad de cuotas para evitar cuotas de $0", 400, "INVALID_INSTALLMENT_AMOUNT");
        }
        const debtId = crypto_1.default.randomUUID();
        const initialStatus = "Pending";
        const newDebt = await db_1.db.transaction(async (tx) => {
            const [insertedDebt] = await tx
                .insert(debts_schema_1.debts)
                .values({
                id: debtId,
                userID: data.userID,
                entityID: data.entityID,
                type: data.type,
                initialAmount,
                description: data.description ?? null,
                status: initialStatus,
                createdAt: (0, drizzle_orm_1.sql) `datetime('now', '-3 hours')`,
                updatedAt: (0, drizzle_orm_1.sql) `datetime('now', '-3 hours')`,
            })
                .returning();
            if (!insertedDebt) {
                throw new AppError_1.AppError("No se pudo crear la deuda", 500, "DEBT_CREATION_FAILED");
            }
            if (installmentsCount > 1) {
                const installmentRows = buildDebtInstallmentRows({
                    debtID: insertedDebt.id,
                    totalAmount: initialAmount,
                    installmentsCount,
                    baseDescription: data.description ||
                        (data.type === "Receivable" ? "Cobro en cuotas" : "Deuda en cuotas"),
                    firstDueDate: data.firstDueDate || getTodayDateStr(),
                    chargeMovementID: null,
                });
                await tx.insert(debts_schema_1.debtInstallments).values(installmentRows);
            }
            return insertedDebt;
        });
        return newDebt;
    },
    getDebts: async (userID) => {
        const rows = await db_1.db
            .select({
            debt: debts_schema_1.debts,
            entity: entities_schema_1.entities,
        })
            .from(debts_schema_1.debts)
            .leftJoin(entities_schema_1.entities, (0, drizzle_orm_1.eq)(debts_schema_1.debts.entityID, entities_schema_1.entities.id))
            .where((0, drizzle_orm_1.eq)(debts_schema_1.debts.userID, userID))
            .all();
        const userDebtIds = rows.map((r) => r.debt.id);
        const movementsMap = {};
        const installmentsMap = {};
        if (userDebtIds.length > 0) {
            const [allMovements, allInstallments] = await Promise.all([
                db_1.db
                    .select({
                    movement: debts_schema_1.debtMovements,
                    accountName: accounts_schema_1.accounts.name,
                    accountBank: accounts_schema_1.accounts.bank,
                })
                    .from(debts_schema_1.debtMovements)
                    .leftJoin(transactions_schema_1.transactions, (0, drizzle_orm_1.eq)(debts_schema_1.debtMovements.transactionID, transactions_schema_1.transactions.id))
                    .leftJoin(accounts_schema_1.accounts, (0, drizzle_orm_1.eq)(transactions_schema_1.transactions.accountID, accounts_schema_1.accounts.id))
                    .where((0, drizzle_orm_1.inArray)(debts_schema_1.debtMovements.debtID, userDebtIds))
                    .orderBy((0, drizzle_orm_1.asc)(debts_schema_1.debtMovements.date), (0, drizzle_orm_1.asc)(debts_schema_1.debtMovements.createdAt))
                    .all(),
                db_1.db
                    .select()
                    .from(debts_schema_1.debtInstallments)
                    .where((0, drizzle_orm_1.inArray)(debts_schema_1.debtInstallments.debtID, userDebtIds))
                    .orderBy((0, drizzle_orm_1.asc)(debts_schema_1.debtInstallments.dueDate), (0, drizzle_orm_1.asc)(debts_schema_1.debtInstallments.installmentNumber))
                    .all(),
            ]);
            for (const m of allMovements) {
                if (!movementsMap[m.movement.debtID])
                    movementsMap[m.movement.debtID] = [];
                const accLabel = m.accountName
                    ? m.accountBank
                        ? `${m.accountBank} - ${m.accountName}`
                        : m.accountName
                    : null;
                movementsMap[m.movement.debtID].push({
                    ...m.movement,
                    accountName: accLabel,
                });
            }
            for (const inst of allInstallments) {
                if (!installmentsMap[inst.debtID])
                    installmentsMap[inst.debtID] = [];
                installmentsMap[inst.debtID].push(inst);
            }
        }
        return rows.map((r) => {
            const mvts = movementsMap[r.debt.id] || [];
            const insts = installmentsMap[r.debt.id] || [];
            const totalCharges = mvts
                .filter((m) => m.type === "CHARGE")
                .reduce((sum, m) => sum + m.amount, 0);
            const totalPayments = mvts
                .filter((m) => m.type === "PAYMENT")
                .reduce((sum, m) => sum + m.amount, 0);
            const initialAmount = r.debt.initialAmount ?? 0;
            const balance = initialAmount + totalCharges - totalPayments;
            const calculatedStatus = balance <= 0 ? "Settled" : "Pending";
            return {
                ...r.debt,
                status: calculatedStatus,
                entity: r.entity?.id ? r.entity : null,
                balance,
                totalCharges,
                totalPayments,
                remainingAmount: Math.max(0, balance),
                totalAmount: initialAmount + totalCharges,
                totalPaid: totalPayments,
                paidAmount: totalPayments,
                movements: mvts,
                installments: insts,
                payments: mvts.filter((m) => m.type === "PAYMENT"),
            };
        });
    },
    getDebtById: async (id, userID) => {
        const debt = await db_1.db
            .select()
            .from(debts_schema_1.debts)
            .where((0, drizzle_orm_1.and)((0, drizzle_orm_1.eq)(debts_schema_1.debts.id, id), (0, drizzle_orm_1.eq)(debts_schema_1.debts.userID, userID)))
            .get();
        if (!debt) {
            throw new AppError_1.AppError("Deuda no encontrada", 404, "DEBT_NOT_FOUND");
        }
        const entity = debt.entityID
            ? (await db_1.db
                .select()
                .from(entities_schema_1.entities)
                .where((0, drizzle_orm_1.eq)(entities_schema_1.entities.id, debt.entityID))
                .get()) || null
            : null;
        const [movementsRows, installments] = await Promise.all([
            db_1.db
                .select({
                movement: debts_schema_1.debtMovements,
                accountName: accounts_schema_1.accounts.name,
                accountBank: accounts_schema_1.accounts.bank,
            })
                .from(debts_schema_1.debtMovements)
                .leftJoin(transactions_schema_1.transactions, (0, drizzle_orm_1.eq)(debts_schema_1.debtMovements.transactionID, transactions_schema_1.transactions.id))
                .leftJoin(accounts_schema_1.accounts, (0, drizzle_orm_1.eq)(transactions_schema_1.transactions.accountID, accounts_schema_1.accounts.id))
                .where((0, drizzle_orm_1.eq)(debts_schema_1.debtMovements.debtID, id))
                .orderBy((0, drizzle_orm_1.asc)(debts_schema_1.debtMovements.date), (0, drizzle_orm_1.asc)(debts_schema_1.debtMovements.createdAt))
                .all(),
            db_1.db
                .select()
                .from(debts_schema_1.debtInstallments)
                .where((0, drizzle_orm_1.eq)(debts_schema_1.debtInstallments.debtID, id))
                .orderBy((0, drizzle_orm_1.asc)(debts_schema_1.debtInstallments.dueDate), (0, drizzle_orm_1.asc)(debts_schema_1.debtInstallments.installmentNumber))
                .all(),
        ]);
        const movements = movementsRows.map((r) => {
            const accLabel = r.accountName
                ? r.accountBank
                    ? `${r.accountBank} - ${r.accountName}`
                    : r.accountName
                : null;
            return {
                ...r.movement,
                accountName: accLabel,
            };
        });
        const totalCharges = movements
            .filter((m) => m.type === "CHARGE")
            .reduce((sum, m) => sum + m.amount, 0);
        const totalPayments = movements
            .filter((m) => m.type === "PAYMENT")
            .reduce((sum, m) => sum + m.amount, 0);
        const initialAmount = debt.initialAmount ?? 0;
        const balance = initialAmount + totalCharges - totalPayments;
        const calculatedStatus = balance <= 0 ? "Settled" : "Pending";
        return {
            ...debt,
            status: calculatedStatus,
            entity,
            balance,
            totalCharges,
            totalPayments,
            remainingAmount: Math.max(0, balance),
            totalAmount: initialAmount + totalCharges,
            totalPaid: totalPayments,
            paidAmount: totalPayments,
            movements,
            installments,
            payments: movements.filter((m) => m.type === "PAYMENT"),
        };
    },
    updateDebt: async (id, userID, data) => {
        const currentDebt = await db_1.db
            .select()
            .from(debts_schema_1.debts)
            .where((0, drizzle_orm_1.and)((0, drizzle_orm_1.eq)(debts_schema_1.debts.id, id), (0, drizzle_orm_1.eq)(debts_schema_1.debts.userID, userID)))
            .get();
        if (!currentDebt) {
            throw new AppError_1.AppError("Deuda no encontrada", 404, "DEBT_NOT_FOUND");
        }
        const effectiveInitialAmount = data.initialAmount !== undefined ? data.initialAmount : (currentDebt.initialAmount ?? 0);
        const movements = await db_1.db
            .select()
            .from(debts_schema_1.debtMovements)
            .where((0, drizzle_orm_1.eq)(debts_schema_1.debtMovements.debtID, id))
            .all();
        const totalCharges = movements
            .filter((m) => m.type === "CHARGE")
            .reduce((sum, m) => sum + m.amount, 0);
        const totalPayments = movements
            .filter((m) => m.type === "PAYMENT")
            .reduce((sum, m) => sum + m.amount, 0);
        const balance = effectiveInitialAmount + totalCharges - totalPayments;
        const calculatedStatus = balance <= 0 ? "Settled" : "Pending";
        const statusToSet = data.initialAmount !== undefined ? calculatedStatus : (data.status ?? calculatedStatus);
        const [updatedDebt] = await db_1.db
            .update(debts_schema_1.debts)
            .set({
            ...data,
            status: statusToSet,
            updatedAt: (0, drizzle_orm_1.sql) `datetime('now', '-3 hours')`,
        })
            .where((0, drizzle_orm_1.and)((0, drizzle_orm_1.eq)(debts_schema_1.debts.id, id), (0, drizzle_orm_1.eq)(debts_schema_1.debts.userID, userID)))
            .returning();
        return updatedDebt;
    },
    addMovement: async (debtID, userID, data) => {
        const debt = await db_1.db
            .select()
            .from(debts_schema_1.debts)
            .where((0, drizzle_orm_1.and)((0, drizzle_orm_1.eq)(debts_schema_1.debts.id, debtID), (0, drizzle_orm_1.eq)(debts_schema_1.debts.userID, userID)))
            .get();
        if (!debt) {
            throw new AppError_1.AppError("Deuda no encontrada", 404, "DEBT_NOT_FOUND");
        }
        const installmentsCount = data.installments ?? 1;
        if (installmentsCount > 1 && data.type !== "CHARGE") {
            throw new AppError_1.AppError("Solo los cargos pueden dividirse en cuotas", 400, "INVALID_INSTALLMENT_MOVEMENT");
        }
        if (installmentsCount > 1 && data.amount < installmentsCount) {
            throw new AppError_1.AppError("El monto total debe ser al menos igual a la cantidad de cuotas para evitar cuotas de $0", 400, "INVALID_INSTALLMENT_AMOUNT");
        }
        let transactionID = null;
        let transactionType = null;
        return await db_1.db.transaction(async (tx) => {
            // 1. Si se provee accountID, aplicar validaciones de saldo estricto y crear transacción
            if (data.accountID) {
                const account = await tx
                    .select()
                    .from(accounts_schema_1.accounts)
                    .where((0, drizzle_orm_1.and)((0, drizzle_orm_1.eq)(accounts_schema_1.accounts.id, data.accountID), (0, drizzle_orm_1.eq)(accounts_schema_1.accounts.userID, userID)))
                    .get();
                if (!account) {
                    throw new AppError_1.AppError("Cuenta bancaria no encontrada", 404, "ACCOUNT_NOT_FOUND");
                }
                if (account.status === "Inactive") {
                    throw new AppError_1.AppError("No se pueden registrar movimientos con una cuenta inactiva", 400, "INACTIVE_ACCOUNT");
                }
                // Determinar tipo de transacción según tipo de deuda y movimiento:
                // - Payable (Debo dinero):
                //     PAYMENT -> Pago a la persona -> Sale dinero de mi cuenta -> Expense
                //     CHARGE  -> Me prestaron más plata -> Entra dinero a mi cuenta -> Income
                // - Receivable (Me deben dinero):
                //     PAYMENT -> La persona me paga -> Entra dinero a mi cuenta -> Income
                //     CHARGE  -> Le presto más plata -> Sale dinero de mi cuenta -> Expense
                if (debt.type === "Payable") {
                    transactionType = data.type === "PAYMENT" ? "Expense" : "Income";
                }
                else {
                    transactionType = data.type === "PAYMENT" ? "Income" : "Expense";
                }
                // Si es Egreso (Expense), verificar saldo disponible en la cuenta (a menos que sea tarjeta de crédito)
                if (transactionType === "Expense") {
                    const currentBalance = account.amount ?? 0;
                    if (!isCreditCard(account.type, account.tag) && data.amount > currentBalance) {
                        throw new AppError_1.AppError("Saldo insuficiente en la cuenta seleccionada", 400, "INSUFFICIENT_FUNDS");
                    }
                }
                transactionID = crypto_1.default.randomUUID();
                const txDescription = `${data.type === "PAYMENT" ? "Pago de deuda" : "Cargo de deuda"}: ${data.description}`;
                const isCard = isCreditCard(account.type, account.tag);
                const txStatus = isCard && transactionType === "Expense" ? "pending" : "completed";
                // Insertar en Transactions
                await tx.insert(transactions_schema_1.transactions).values({
                    id: transactionID,
                    userID: userID,
                    type: transactionType,
                    amount: data.amount,
                    accountID: data.accountID,
                    toAccountID: null,
                    categoryID: null,
                    entityID: debt.entityID,
                    date: data.date,
                    description: txDescription,
                    status: txStatus,
                    createdAt: (0, drizzle_orm_1.sql) `datetime('now', '-3 hours')`,
                    updatedAt: (0, drizzle_orm_1.sql) `datetime('now', '-3 hours')`,
                });
                // Actualizar saldo de la cuenta
                const newBalance = isCard
                    ? transactionType === "Expense"
                        ? (account.amount ?? 0) + data.amount
                        : (account.amount ?? 0) - data.amount
                    : transactionType === "Expense"
                        ? (account.amount ?? 0) - data.amount
                        : (account.amount ?? 0) + data.amount;
                await tx
                    .update(accounts_schema_1.accounts)
                    .set({ amount: newBalance, updatedAt: (0, drizzle_orm_1.sql) `datetime('now', '-3 hours')` })
                    .where((0, drizzle_orm_1.eq)(accounts_schema_1.accounts.id, account.id));
            }
            // 2. Inserta el registro en DebtMovements
            const movementID = crypto_1.default.randomUUID();
            const [insertedMovement] = await tx
                .insert(debts_schema_1.debtMovements)
                .values({
                id: movementID,
                debtID: debt.id,
                type: data.type,
                amount: data.amount,
                description: data.description,
                date: data.date,
                transactionID: transactionID || null,
                createdAt: (0, drizzle_orm_1.sql) `datetime('now', '-3 hours')`,
            })
                .returning();
            // 2b. Si es un cargo en cuotas, generar el plan de cuotas en DebtInstallments
            if (data.type === "CHARGE" && installmentsCount > 1) {
                const installmentRows = buildDebtInstallmentRows({
                    debtID: debt.id,
                    totalAmount: data.amount,
                    installmentsCount,
                    baseDescription: data.description,
                    firstDueDate: data.firstDueDate || data.date,
                    chargeMovementID: insertedMovement.id,
                });
                await tx.insert(debts_schema_1.debtInstallments).values(installmentRows);
            }
            // 3. Recalcular el balance total de la deuda: initialAmount + SUM(cargos) - SUM(pagos)
            const { balance: currentBalance, totalCharges, totalPayments, status: newStatus } = await recalculateDebtBalanceAndStatus(tx, debt.id, debt.initialAmount ?? 0);
            return {
                movement: insertedMovement,
                debtStatus: newStatus,
                balance: currentBalance,
                totalCharges,
                totalPayments,
            };
        });
    },
    deleteMovement: async (movementID, userID) => {
        return await db_1.db.transaction(async (tx) => {
            const row = await tx
                .select({
                movement: debts_schema_1.debtMovements,
                debt: debts_schema_1.debts,
            })
                .from(debts_schema_1.debtMovements)
                .innerJoin(debts_schema_1.debts, (0, drizzle_orm_1.eq)(debts_schema_1.debtMovements.debtID, debts_schema_1.debts.id))
                .where((0, drizzle_orm_1.and)((0, drizzle_orm_1.eq)(debts_schema_1.debtMovements.id, movementID), (0, drizzle_orm_1.eq)(debts_schema_1.debts.userID, userID)))
                .get();
            if (!row) {
                throw new AppError_1.AppError("Movimiento no encontrado", 404, "MOVEMENT_NOT_FOUND");
            }
            const { movement, debt } = row;
            // 1a. Si era un PAYMENT vinculado a una cuota de deuda, devolver la cuota a estado pending
            if (movement.type === "PAYMENT") {
                await tx
                    .update(debts_schema_1.debtInstallments)
                    .set({
                    status: "pending",
                    paymentMovementID: null,
                    updatedAt: (0, drizzle_orm_1.sql) `datetime('now', '-3 hours')`,
                })
                    .where((0, drizzle_orm_1.eq)(debts_schema_1.debtInstallments.paymentMovementID, movement.id));
            }
            // 1b. Si era un CHARGE con plan de cuotas, revertir pagos de cuotas ya abonadas y limpiar el plan
            if (movement.type === "CHARGE") {
                const linkedInstallments = await tx
                    .select()
                    .from(debts_schema_1.debtInstallments)
                    .where((0, drizzle_orm_1.eq)(debts_schema_1.debtInstallments.chargeMovementID, movement.id))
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
                                    await revertDebtLinkedTransaction(tx, payTx);
                                }
                            }
                            await tx.delete(debts_schema_1.debtMovements).where((0, drizzle_orm_1.eq)(debts_schema_1.debtMovements.id, payMovement.id));
                        }
                    }
                }
                if (linkedInstallments.length > 0) {
                    await tx
                        .delete(debts_schema_1.debtInstallments)
                        .where((0, drizzle_orm_1.eq)(debts_schema_1.debtInstallments.chargeMovementID, movement.id));
                }
            }
            // 1c. Si el movimiento tiene un transactionID, eliminar esa transacción y restaurar saldo en Accounts
            if (movement.transactionID) {
                const txRecord = await tx
                    .select()
                    .from(transactions_schema_1.transactions)
                    .where((0, drizzle_orm_1.eq)(transactions_schema_1.transactions.id, movement.transactionID))
                    .get();
                if (txRecord) {
                    await revertDebtLinkedTransaction(tx, txRecord);
                }
            }
            // 2. Elimina el registro de DebtMovements
            await tx.delete(debts_schema_1.debtMovements).where((0, drizzle_orm_1.eq)(debts_schema_1.debtMovements.id, movement.id));
            // 3. Recalcular el balance total de la Deuda para actualizar su status
            const { balance: currentBalance, status: newStatus } = await recalculateDebtBalanceAndStatus(tx, debt.id, debt.initialAmount ?? 0);
            return {
                deletedMovementId: movement.id,
                debtId: debt.id,
                debtStatus: newStatus,
                balance: currentBalance,
            };
        });
    },
    payDebtInstallment: async (installmentID, userID, data) => {
        return await db_1.db.transaction(async (tx) => {
            const row = await tx
                .select({
                installment: debts_schema_1.debtInstallments,
                debt: debts_schema_1.debts,
            })
                .from(debts_schema_1.debtInstallments)
                .innerJoin(debts_schema_1.debts, (0, drizzle_orm_1.eq)(debts_schema_1.debtInstallments.debtID, debts_schema_1.debts.id))
                .where((0, drizzle_orm_1.and)((0, drizzle_orm_1.eq)(debts_schema_1.debtInstallments.id, installmentID), (0, drizzle_orm_1.eq)(debts_schema_1.debts.userID, userID)))
                .get();
            if (!row) {
                throw new AppError_1.AppError("Cuota de deuda no encontrada", 404, "DEBT_INSTALLMENT_NOT_FOUND");
            }
            const { installment, debt } = row;
            if (installment.status !== "pending") {
                throw new AppError_1.AppError("Esta cuota ya se encuentra registrada como pagada/cobrada", 400, "INVALID_INSTALLMENT_STATUS");
            }
            // Atomic status claim to prevent concurrent double-pay race
            const [claimedInstallment] = await tx
                .update(debts_schema_1.debtInstallments)
                .set({
                status: "paid",
                updatedAt: (0, drizzle_orm_1.sql) `datetime('now', '-3 hours')`,
            })
                .where((0, drizzle_orm_1.and)((0, drizzle_orm_1.eq)(debts_schema_1.debtInstallments.id, installment.id), (0, drizzle_orm_1.eq)(debts_schema_1.debtInstallments.status, "pending")))
                .returning();
            if (!claimedInstallment) {
                throw new AppError_1.AppError("Esta cuota ya se encuentra registrada como pagada/cobrada", 400, "INVALID_INSTALLMENT_STATUS");
            }
            const payDate = data.date || getTodayDateStr();
            let transactionID = null;
            if (data.accountID) {
                const account = await tx
                    .select()
                    .from(accounts_schema_1.accounts)
                    .where((0, drizzle_orm_1.and)((0, drizzle_orm_1.eq)(accounts_schema_1.accounts.id, data.accountID), (0, drizzle_orm_1.eq)(accounts_schema_1.accounts.userID, userID)))
                    .get();
                if (!account) {
                    throw new AppError_1.AppError("Cuenta bancaria no encontrada", 404, "ACCOUNT_NOT_FOUND");
                }
                if (account.status === "Inactive") {
                    throw new AppError_1.AppError("No se pueden registrar pagos o cobros con una cuenta inactiva", 400, "INACTIVE_ACCOUNT");
                }
                if (isCreditCard(account.type, account.tag)) {
                    throw new AppError_1.AppError("No puedes registrar el pago o cobro de una cuota de deuda utilizando una tarjeta de crédito. Selecciona una cuenta bancaria, billetera o efectivo.", 400, "CREDIT_CARD_ACCOUNT_NOT_ALLOWED");
                }
                const transactionType = debt.type === "Payable" ? "Expense" : "Income";
                if (transactionType === "Expense" && installment.amount > (account.amount ?? 0)) {
                    throw new AppError_1.AppError("Saldo insuficiente en la cuenta seleccionada", 400, "INSUFFICIENT_FUNDS");
                }
                transactionID = crypto_1.default.randomUUID();
                const txDescription = debt.type === "Payable"
                    ? `Pago de cuota de deuda: ${installment.description}`
                    : `Cobro de cuota: ${installment.description}`;
                await tx.insert(transactions_schema_1.transactions).values({
                    id: transactionID,
                    userID,
                    type: transactionType,
                    amount: installment.amount,
                    accountID: account.id,
                    toAccountID: null,
                    categoryID: null,
                    entityID: debt.entityID,
                    date: payDate,
                    description: txDescription,
                    status: "completed",
                    createdAt: (0, drizzle_orm_1.sql) `datetime('now', '-3 hours')`,
                    updatedAt: (0, drizzle_orm_1.sql) `datetime('now', '-3 hours')`,
                });
                const newBalance = transactionType === "Expense"
                    ? (account.amount ?? 0) - installment.amount
                    : (account.amount ?? 0) + installment.amount;
                await tx
                    .update(accounts_schema_1.accounts)
                    .set({ amount: newBalance, updatedAt: (0, drizzle_orm_1.sql) `datetime('now', '-3 hours')` })
                    .where((0, drizzle_orm_1.eq)(accounts_schema_1.accounts.id, account.id));
            }
            const movementID = crypto_1.default.randomUUID();
            const [insertedMovement] = await tx
                .insert(debts_schema_1.debtMovements)
                .values({
                id: movementID,
                debtID: debt.id,
                type: "PAYMENT",
                amount: installment.amount,
                description: installment.description,
                date: payDate,
                transactionID,
                createdAt: (0, drizzle_orm_1.sql) `datetime('now', '-3 hours')`,
            })
                .returning();
            const [updatedInstallment] = await tx
                .update(debts_schema_1.debtInstallments)
                .set({
                paymentMovementID: insertedMovement.id,
                updatedAt: (0, drizzle_orm_1.sql) `datetime('now', '-3 hours')`,
            })
                .where((0, drizzle_orm_1.eq)(debts_schema_1.debtInstallments.id, installment.id))
                .returning();
            const { balance, status: debtStatus } = await recalculateDebtBalanceAndStatus(tx, debt.id, debt.initialAmount ?? 0);
            return {
                installment: updatedInstallment,
                movement: insertedMovement,
                debtStatus,
                balance,
            };
        });
    },
    payDebtInstallmentsBatch: async (installmentIds, userID, data) => {
        const uniqueIds = Array.from(new Set(installmentIds));
        if (uniqueIds.length === 0) {
            throw new AppError_1.AppError("Debe seleccionar al menos una cuota", 400, "EMPTY_BATCH");
        }
        return await db_1.db.transaction(async (tx) => {
            const rows = await tx
                .select({
                installment: debts_schema_1.debtInstallments,
                debt: debts_schema_1.debts,
            })
                .from(debts_schema_1.debtInstallments)
                .innerJoin(debts_schema_1.debts, (0, drizzle_orm_1.eq)(debts_schema_1.debtInstallments.debtID, debts_schema_1.debts.id))
                .where((0, drizzle_orm_1.and)((0, drizzle_orm_1.inArray)(debts_schema_1.debtInstallments.id, uniqueIds), (0, drizzle_orm_1.eq)(debts_schema_1.debts.userID, userID)))
                .orderBy((0, drizzle_orm_1.asc)(debts_schema_1.debtInstallments.dueDate), (0, drizzle_orm_1.asc)(debts_schema_1.debtInstallments.installmentNumber))
                .all();
            if (rows.length !== uniqueIds.length) {
                throw new AppError_1.AppError("Una o más cuotas de deuda no fueron encontradas", 404, "DEBT_INSTALLMENT_NOT_FOUND");
            }
            let totalAmount = 0;
            let totalPayableExpense = 0;
            for (const { installment, debt } of rows) {
                if (installment.status !== "pending") {
                    throw new AppError_1.AppError("Una o más cuotas ya se encuentran registradas como pagadas/cobradas", 400, "INVALID_INSTALLMENT_STATUS");
                }
                totalAmount += installment.amount;
                if (debt.type === "Payable") {
                    totalPayableExpense += installment.amount;
                }
            }
            // Validate optional account upfront before mutating any state
            let account;
            if (data.accountID) {
                account = await tx
                    .select()
                    .from(accounts_schema_1.accounts)
                    .where((0, drizzle_orm_1.and)((0, drizzle_orm_1.eq)(accounts_schema_1.accounts.id, data.accountID), (0, drizzle_orm_1.eq)(accounts_schema_1.accounts.userID, userID)))
                    .get();
                if (!account) {
                    throw new AppError_1.AppError("Cuenta bancaria no encontrada", 404, "ACCOUNT_NOT_FOUND");
                }
                if (account.status === "Inactive") {
                    throw new AppError_1.AppError("No se pueden registrar pagos o cobros con una cuenta inactiva", 400, "INACTIVE_ACCOUNT");
                }
                if (isCreditCard(account.type, account.tag)) {
                    throw new AppError_1.AppError("No puedes registrar el pago o cobro de cuotas de deuda utilizando una tarjeta de crédito. Selecciona una cuenta bancaria, billetera o efectivo.", 400, "CREDIT_CARD_ACCOUNT_NOT_ALLOWED");
                }
                if (totalPayableExpense > 0 && totalPayableExpense > (account.amount ?? 0)) {
                    throw new AppError_1.AppError("Saldo insuficiente en la cuenta seleccionada para cubrir el total de las cuotas", 400, "INSUFFICIENT_FUNDS");
                }
            }
            // Atomic status claim to prevent concurrent double-pay races
            const claimed = await tx
                .update(debts_schema_1.debtInstallments)
                .set({
                status: "paid",
                updatedAt: (0, drizzle_orm_1.sql) `datetime('now', '-3 hours')`,
            })
                .where((0, drizzle_orm_1.and)((0, drizzle_orm_1.inArray)(debts_schema_1.debtInstallments.id, uniqueIds), (0, drizzle_orm_1.eq)(debts_schema_1.debtInstallments.status, "pending")))
                .returning({ id: debts_schema_1.debtInstallments.id });
            if (claimed.length !== uniqueIds.length) {
                throw new AppError_1.AppError("Una o más cuotas ya fueron registradas como pagadas/cobradas", 400, "INVALID_INSTALLMENT_STATUS");
            }
            const payDate = data.date || getTodayDateStr();
            let currentAccountBalance = account ? (account.amount ?? 0) : 0;
            const touchedDebts = new Map();
            for (const { installment, debt } of rows) {
                let transactionID = null;
                if (account) {
                    const transactionType = debt.type === "Payable" ? "Expense" : "Income";
                    transactionID = crypto_1.default.randomUUID();
                    const txDescription = debt.type === "Payable"
                        ? `Pago de cuota de deuda: ${installment.description}`
                        : `Cobro de cuota: ${installment.description}`;
                    await tx.insert(transactions_schema_1.transactions).values({
                        id: transactionID,
                        userID,
                        type: transactionType,
                        amount: installment.amount,
                        accountID: account.id,
                        toAccountID: null,
                        categoryID: null,
                        entityID: debt.entityID,
                        date: payDate,
                        description: txDescription,
                        status: "completed",
                        createdAt: (0, drizzle_orm_1.sql) `datetime('now', '-3 hours')`,
                        updatedAt: (0, drizzle_orm_1.sql) `datetime('now', '-3 hours')`,
                    });
                    currentAccountBalance =
                        transactionType === "Expense"
                            ? currentAccountBalance - installment.amount
                            : currentAccountBalance + installment.amount;
                }
                const movementID = crypto_1.default.randomUUID();
                await tx.insert(debts_schema_1.debtMovements).values({
                    id: movementID,
                    debtID: debt.id,
                    type: "PAYMENT",
                    amount: installment.amount,
                    description: installment.description,
                    date: payDate,
                    transactionID,
                    createdAt: (0, drizzle_orm_1.sql) `datetime('now', '-3 hours')`,
                });
                await tx
                    .update(debts_schema_1.debtInstallments)
                    .set({
                    paymentMovementID: movementID,
                    updatedAt: (0, drizzle_orm_1.sql) `datetime('now', '-3 hours')`,
                })
                    .where((0, drizzle_orm_1.eq)(debts_schema_1.debtInstallments.id, installment.id));
                touchedDebts.set(debt.id, debt.initialAmount ?? 0);
            }
            if (account) {
                await tx
                    .update(accounts_schema_1.accounts)
                    .set({
                    amount: currentAccountBalance,
                    updatedAt: (0, drizzle_orm_1.sql) `datetime('now', '-3 hours')`,
                })
                    .where((0, drizzle_orm_1.eq)(accounts_schema_1.accounts.id, account.id));
            }
            for (const [debtID, initialAmount] of touchedDebts.entries()) {
                await recalculateDebtBalanceAndStatus(tx, debtID, initialAmount);
            }
            return {
                paidCount: rows.length,
                totalAmount,
                installmentIds: uniqueIds,
            };
        });
    },
    unpayDebtInstallment: async (installmentID, userID) => {
        return await db_1.db.transaction(async (tx) => {
            const row = await tx
                .select({
                installment: debts_schema_1.debtInstallments,
                debt: debts_schema_1.debts,
            })
                .from(debts_schema_1.debtInstallments)
                .innerJoin(debts_schema_1.debts, (0, drizzle_orm_1.eq)(debts_schema_1.debtInstallments.debtID, debts_schema_1.debts.id))
                .where((0, drizzle_orm_1.and)((0, drizzle_orm_1.eq)(debts_schema_1.debtInstallments.id, installmentID), (0, drizzle_orm_1.eq)(debts_schema_1.debts.userID, userID)))
                .get();
            if (!row) {
                throw new AppError_1.AppError("Cuota de deuda no encontrada", 404, "DEBT_INSTALLMENT_NOT_FOUND");
            }
            const { installment, debt } = row;
            if (installment.status !== "paid") {
                throw new AppError_1.AppError("Esta cuota no se encuentra pagada/cobrada", 400, "INVALID_INSTALLMENT_STATUS");
            }
            // Atomic status claim to prevent concurrent double-unpay race
            const [updatedInstallment] = await tx
                .update(debts_schema_1.debtInstallments)
                .set({
                status: "pending",
                paymentMovementID: null,
                updatedAt: (0, drizzle_orm_1.sql) `datetime('now', '-3 hours')`,
            })
                .where((0, drizzle_orm_1.and)((0, drizzle_orm_1.eq)(debts_schema_1.debtInstallments.id, installment.id), (0, drizzle_orm_1.eq)(debts_schema_1.debtInstallments.status, "paid")))
                .returning();
            if (!updatedInstallment) {
                throw new AppError_1.AppError("Esta cuota no se encuentra pagada/cobrada", 400, "INVALID_INSTALLMENT_STATUS");
            }
            if (installment.paymentMovementID) {
                const payMovement = await tx
                    .select()
                    .from(debts_schema_1.debtMovements)
                    .where((0, drizzle_orm_1.eq)(debts_schema_1.debtMovements.id, installment.paymentMovementID))
                    .get();
                if (payMovement) {
                    if (payMovement.transactionID) {
                        const payTx = await tx
                            .select()
                            .from(transactions_schema_1.transactions)
                            .where((0, drizzle_orm_1.eq)(transactions_schema_1.transactions.id, payMovement.transactionID))
                            .get();
                        if (payTx) {
                            await revertDebtLinkedTransaction(tx, payTx);
                        }
                    }
                    await tx.delete(debts_schema_1.debtMovements).where((0, drizzle_orm_1.eq)(debts_schema_1.debtMovements.id, payMovement.id));
                }
            }
            const { balance, status: debtStatus } = await recalculateDebtBalanceAndStatus(tx, debt.id, debt.initialAmount ?? 0);
            return {
                installment: updatedInstallment,
                debtStatus,
                balance,
            };
        });
    },
    deleteInstallmentPlan: async (planGroupId, userID) => {
        return await db_1.db.transaction(async (tx) => {
            const planRows = await tx
                .select({
                installment: debts_schema_1.debtInstallments,
                debt: debts_schema_1.debts,
            })
                .from(debts_schema_1.debtInstallments)
                .innerJoin(debts_schema_1.debts, (0, drizzle_orm_1.eq)(debts_schema_1.debtInstallments.debtID, debts_schema_1.debts.id))
                .where((0, drizzle_orm_1.and)((0, drizzle_orm_1.eq)(debts_schema_1.debtInstallments.planGroupId, planGroupId), (0, drizzle_orm_1.eq)(debts_schema_1.debts.userID, userID)))
                .all();
            if (planRows.length === 0) {
                throw new AppError_1.AppError("Plan de cuotas no encontrado", 404, "INSTALLMENT_PLAN_NOT_FOUND");
            }
            const debt = planRows[0].debt;
            const chargeMovementID = planRows[0].installment.chargeMovementID;
            // 1. Revert and delete any paid PAYMENT movements belonging to this plan
            for (const { installment } of planRows) {
                if (installment.paymentMovementID) {
                    const payMovement = await tx
                        .select()
                        .from(debts_schema_1.debtMovements)
                        .where((0, drizzle_orm_1.eq)(debts_schema_1.debtMovements.id, installment.paymentMovementID))
                        .get();
                    if (payMovement) {
                        if (payMovement.transactionID) {
                            const payTx = await tx
                                .select()
                                .from(transactions_schema_1.transactions)
                                .where((0, drizzle_orm_1.eq)(transactions_schema_1.transactions.id, payMovement.transactionID))
                                .get();
                            if (payTx) {
                                await revertDebtLinkedTransaction(tx, payTx);
                            }
                        }
                        await tx.delete(debts_schema_1.debtMovements).where((0, drizzle_orm_1.eq)(debts_schema_1.debtMovements.id, payMovement.id));
                    }
                }
            }
            // 2. Delete all installments in the plan
            await tx
                .delete(debts_schema_1.debtInstallments)
                .where((0, drizzle_orm_1.eq)(debts_schema_1.debtInstallments.planGroupId, planGroupId));
            // 3. If the plan originated from a CHARGE movement, also revert & delete that CHARGE
            if (chargeMovementID) {
                const chargeMovement = await tx
                    .select()
                    .from(debts_schema_1.debtMovements)
                    .where((0, drizzle_orm_1.eq)(debts_schema_1.debtMovements.id, chargeMovementID))
                    .get();
                if (chargeMovement) {
                    if (chargeMovement.transactionID) {
                        const chargeTx = await tx
                            .select()
                            .from(transactions_schema_1.transactions)
                            .where((0, drizzle_orm_1.eq)(transactions_schema_1.transactions.id, chargeMovement.transactionID))
                            .get();
                        if (chargeTx) {
                            await revertDebtLinkedTransaction(tx, chargeTx);
                        }
                    }
                    await tx.delete(debts_schema_1.debtMovements).where((0, drizzle_orm_1.eq)(debts_schema_1.debtMovements.id, chargeMovement.id));
                }
            }
            const { balance, status: debtStatus } = await recalculateDebtBalanceAndStatus(tx, debt.id, debt.initialAmount ?? 0);
            return {
                deletedPlanGroupId: planGroupId,
                debtId: debt.id,
                debtStatus,
                balance,
            };
        });
    },
    getPendingDebtInstallments: async (userID, month, year) => {
        const conditions = [
            (0, drizzle_orm_1.eq)(debts_schema_1.debts.userID, userID),
            (0, drizzle_orm_1.eq)(debts_schema_1.debts.status, "Pending"),
            (0, drizzle_orm_1.eq)(debts_schema_1.debtInstallments.status, "pending"),
        ];
        if (year && month) {
            const formattedMonth = String(month).padStart(2, "0");
            conditions.push((0, drizzle_orm_1.like)(debts_schema_1.debtInstallments.dueDate, `${year}-${formattedMonth}%`));
        }
        else if (year) {
            conditions.push((0, drizzle_orm_1.like)(debts_schema_1.debtInstallments.dueDate, `${year}-%`));
        }
        const rows = await db_1.db
            .select({
            installment: debts_schema_1.debtInstallments,
            debtType: debts_schema_1.debts.type,
            entityName: entities_schema_1.entities.name,
        })
            .from(debts_schema_1.debtInstallments)
            .innerJoin(debts_schema_1.debts, (0, drizzle_orm_1.eq)(debts_schema_1.debtInstallments.debtID, debts_schema_1.debts.id))
            .leftJoin(entities_schema_1.entities, (0, drizzle_orm_1.eq)(debts_schema_1.debts.entityID, entities_schema_1.entities.id))
            .where((0, drizzle_orm_1.and)(...conditions))
            .orderBy((0, drizzle_orm_1.asc)(debts_schema_1.debtInstallments.dueDate), (0, drizzle_orm_1.asc)(debts_schema_1.debtInstallments.installmentNumber))
            .all();
        return rows.map((r) => ({
            ...r.installment,
            debtType: (r.debtType === "Receivable" ? "Receivable" : "Payable"),
            entityName: r.entityName || "Entidad",
        }));
    },
    deleteDebt: async (id, userID) => {
        const currentDebt = await db_1.db
            .select()
            .from(debts_schema_1.debts)
            .where((0, drizzle_orm_1.and)((0, drizzle_orm_1.eq)(debts_schema_1.debts.id, id), (0, drizzle_orm_1.eq)(debts_schema_1.debts.userID, userID)))
            .get();
        if (!currentDebt) {
            throw new AppError_1.AppError("Deuda no encontrada", 404, "DEBT_NOT_FOUND");
        }
        await db_1.db.transaction(async (tx) => {
            // 1. Obtener todos los movimientos asociados
            const movements = await tx
                .select()
                .from(debts_schema_1.debtMovements)
                .where((0, drizzle_orm_1.eq)(debts_schema_1.debtMovements.debtID, id))
                .all();
            // 2. Para cada movimiento, revertir transacción y cuenta vinculada
            for (const m of movements) {
                if (m.transactionID) {
                    const txRecord = await tx
                        .select()
                        .from(transactions_schema_1.transactions)
                        .where((0, drizzle_orm_1.eq)(transactions_schema_1.transactions.id, m.transactionID))
                        .get();
                    if (txRecord) {
                        await revertDebtLinkedTransaction(tx, txRecord);
                    }
                }
            }
            // 3. Eliminar planes de cuotas y movimientos explícitamente (sin depender de PRAGMA foreign_keys)
            await tx.delete(debts_schema_1.debtInstallments).where((0, drizzle_orm_1.eq)(debts_schema_1.debtInstallments.debtID, id));
            await tx.delete(debts_schema_1.debtMovements).where((0, drizzle_orm_1.eq)(debts_schema_1.debtMovements.debtID, id));
            // 4. Eliminar la deuda
            await tx.delete(debts_schema_1.debts).where((0, drizzle_orm_1.and)((0, drizzle_orm_1.eq)(debts_schema_1.debts.id, id), (0, drizzle_orm_1.eq)(debts_schema_1.debts.userID, userID)));
        });
    },
};
