/**
 * Pure date and credit-card due-date utilities aligned with Argentina UTC-3
 * and TransactionForm's closingDay/dueDate rules.
 */

export const cleanDateString = (dateStr?: string | null): string => {
  if (!dateStr) return "";
  return dateStr.split(/[T ]/)[0].trim();
};

/** Returns today's date in YYYY-MM-DD using Argentina UTC-3 timezone. */
export const getArgentinaToday = (now: Date = new Date()): string => {
  const shifted = new Date(now.getTime() - 3 * 60 * 60 * 1000);
  const year = shifted.getUTCFullYear();
  const month = String(shifted.getUTCMonth() + 1).padStart(2, "0");
  const day = String(shifted.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
};

/** Adds `months` to a YYYY-MM-DD date string, clamping day to month end (e.g. Jan 31 + 1 -> Feb 28). */
export const addMonthsToDateString = (baseDateStr: string, months: number): string => {
  const clean = cleanDateString(baseDateStr);
  const parts = clean.split("-");
  if (parts.length !== 3) return clean;

  const year = parseInt(parts[0], 10);
  const monthIndex = parseInt(parts[1], 10) - 1;
  const day = parseInt(parts[2], 10);
  if (Number.isNaN(year) || Number.isNaN(monthIndex) || Number.isNaN(day)) {
    return clean;
  }

  const totalMonths = year * 12 + monthIndex + months;
  const targetYear = Math.floor(totalMonths / 12);
  const targetMonthIndex = ((totalMonths % 12) + 12) % 12;
  const lastDayOfTargetMonth = new Date(
    Date.UTC(targetYear, targetMonthIndex + 1, 0)
  ).getUTCDate();
  const clampedDay = Math.min(day, lastDayOfTargetMonth);

  return `${targetYear}-${String(targetMonthIndex + 1).padStart(2, "0")}-${String(
    clampedDay
  ).padStart(2, "0")}`;
};

/**
 * Mirrors TransactionForm's credit card 1st installment due-date calculation:
 * - Typical card (dueDay < closingDay, e.g. closes 27, due 10 next month):
 *   purchase day <= closingDay -> +1 month, clamped to dueDay
 *   purchase day > closingDay  -> +2 months, clamped to dueDay
 * - Same-month due card (dueDay >= closingDay, e.g. closes 10, due 25):
 *   purchase day <= closingDay -> +0 months, clamped to dueDay
 *   purchase day > closingDay  -> +1 month, clamped to dueDay
 */
export const computeCreditCardFirstDueDate = (
  purchaseDateStr: string,
  closingDay?: number | null,
  dueDay?: number | null
): string => {
  const clean = cleanDateString(purchaseDateStr);
  const parts = clean.split("-");
  if (parts.length !== 3) return clean;

  const purchaseDay = parseInt(parts[2], 10);
  if (Number.isNaN(purchaseDay)) return clean;

  let offsetMonths = 1;
  if (closingDay && closingDay >= 1 && closingDay <= 31) {
    const dueNextMonth = dueDay && dueDay >= 1 && dueDay <= 31 ? dueDay < closingDay : true;
    if (dueNextMonth) {
      offsetMonths = purchaseDay > closingDay ? 2 : 1;
    } else {
      offsetMonths = purchaseDay > closingDay ? 1 : 0;
    }
  }

  const shifted = addMonthsToDateString(clean, offsetMonths);
  if (!dueDay || dueDay < 1 || dueDay > 31) return shifted;

  const shiftedParts = shifted.split("-");
  const targetYear = parseInt(shiftedParts[0], 10);
  const targetMonthIndex = parseInt(shiftedParts[1], 10) - 1;
  const lastDay = new Date(Date.UTC(targetYear, targetMonthIndex + 1, 0)).getUTCDate();
  const clampedDay = Math.min(dueDay, lastDay);

  return `${targetYear}-${String(targetMonthIndex + 1).padStart(2, "0")}-${String(
    clampedDay
  ).padStart(2, "0")}`;
};

export const formatDisplayDateAr = (dateStr?: string | null): string => {
  const clean = cleanDateString(dateStr);
  const parts = clean.split("-");
  if (parts.length !== 3) return clean || "-";
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
};

export const formatCurrencyArs = (amount: number): string =>
  new Intl.NumberFormat("es-AR", {
    style: "currency",
    currency: "ARS",
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(amount);
