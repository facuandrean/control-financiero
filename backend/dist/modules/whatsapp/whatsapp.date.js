"use strict";
/**
 * Pure date and credit-card due-date utilities aligned with Argentina UTC-3
 * and TransactionForm's closingDay/dueDate rules.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.formatCurrencyArs = exports.formatDisplayDateAr = exports.computeCreditCardFirstDueDate = exports.addMonthsToDateString = exports.getArgentinaToday = exports.cleanDateString = void 0;
const cleanDateString = (dateStr) => {
    if (!dateStr)
        return "";
    return dateStr.split(/[T ]/)[0].trim();
};
exports.cleanDateString = cleanDateString;
/** Returns today's date in YYYY-MM-DD using Argentina UTC-3 timezone. */
const getArgentinaToday = (now = new Date()) => {
    const shifted = new Date(now.getTime() - 3 * 60 * 60 * 1000);
    const year = shifted.getUTCFullYear();
    const month = String(shifted.getUTCMonth() + 1).padStart(2, "0");
    const day = String(shifted.getUTCDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
};
exports.getArgentinaToday = getArgentinaToday;
/** Adds `months` to a YYYY-MM-DD date string, clamping day to month end (e.g. Jan 31 + 1 -> Feb 28). */
const addMonthsToDateString = (baseDateStr, months) => {
    const clean = (0, exports.cleanDateString)(baseDateStr);
    const parts = clean.split("-");
    if (parts.length !== 3)
        return clean;
    const year = parseInt(parts[0], 10);
    const monthIndex = parseInt(parts[1], 10) - 1;
    const day = parseInt(parts[2], 10);
    if (Number.isNaN(year) || Number.isNaN(monthIndex) || Number.isNaN(day)) {
        return clean;
    }
    const totalMonths = year * 12 + monthIndex + months;
    const targetYear = Math.floor(totalMonths / 12);
    const targetMonthIndex = ((totalMonths % 12) + 12) % 12;
    const lastDayOfTargetMonth = new Date(Date.UTC(targetYear, targetMonthIndex + 1, 0)).getUTCDate();
    const clampedDay = Math.min(day, lastDayOfTargetMonth);
    return `${targetYear}-${String(targetMonthIndex + 1).padStart(2, "0")}-${String(clampedDay).padStart(2, "0")}`;
};
exports.addMonthsToDateString = addMonthsToDateString;
/**
 * Mirrors TransactionForm's credit card 1st installment due-date calculation:
 * - Typical card (dueDay < closingDay, e.g. closes 27, due 10 next month):
 *   purchase day <= closingDay -> +1 month, clamped to dueDay
 *   purchase day > closingDay  -> +2 months, clamped to dueDay
 * - Same-month due card (dueDay >= closingDay, e.g. closes 10, due 25):
 *   purchase day <= closingDay -> +0 months, clamped to dueDay
 *   purchase day > closingDay  -> +1 month, clamped to dueDay
 */
const computeCreditCardFirstDueDate = (purchaseDateStr, closingDay, dueDay) => {
    const clean = (0, exports.cleanDateString)(purchaseDateStr);
    const parts = clean.split("-");
    if (parts.length !== 3)
        return clean;
    const purchaseDay = parseInt(parts[2], 10);
    if (Number.isNaN(purchaseDay))
        return clean;
    let offsetMonths = 1;
    if (closingDay && closingDay >= 1 && closingDay <= 31) {
        const dueNextMonth = dueDay && dueDay >= 1 && dueDay <= 31 ? dueDay < closingDay : true;
        if (dueNextMonth) {
            offsetMonths = purchaseDay > closingDay ? 2 : 1;
        }
        else {
            offsetMonths = purchaseDay > closingDay ? 1 : 0;
        }
    }
    const shifted = (0, exports.addMonthsToDateString)(clean, offsetMonths);
    if (!dueDay || dueDay < 1 || dueDay > 31)
        return shifted;
    const shiftedParts = shifted.split("-");
    const targetYear = parseInt(shiftedParts[0], 10);
    const targetMonthIndex = parseInt(shiftedParts[1], 10) - 1;
    const lastDay = new Date(Date.UTC(targetYear, targetMonthIndex + 1, 0)).getUTCDate();
    const clampedDay = Math.min(dueDay, lastDay);
    return `${targetYear}-${String(targetMonthIndex + 1).padStart(2, "0")}-${String(clampedDay).padStart(2, "0")}`;
};
exports.computeCreditCardFirstDueDate = computeCreditCardFirstDueDate;
const formatDisplayDateAr = (dateStr) => {
    const clean = (0, exports.cleanDateString)(dateStr);
    const parts = clean.split("-");
    if (parts.length !== 3)
        return clean || "-";
    return `${parts[2]}/${parts[1]}/${parts[0]}`;
};
exports.formatDisplayDateAr = formatDisplayDateAr;
const formatCurrencyArs = (amount) => new Intl.NumberFormat("es-AR", {
    style: "currency",
    currency: "ARS",
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
}).format(amount);
exports.formatCurrencyArs = formatCurrencyArs;
