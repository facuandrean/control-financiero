/**
 * Returns the exclusive upper-bound ISO date ("YYYY-MM-01") for the month
 * immediately following (year, month). Comparing `date < getNextMonthStart(y, m)`
 * includes all movements up to the end of the selected month (both `YYYY-MM-DD`
 * and full ISO timestamps) while preserving SQLite index range scans.
 */
export const getNextMonthStart = (year: number, month: number): string => {
  const nextYear = month === 12 ? year + 1 : year;
  const nextMonth = month === 12 ? 1 : month + 1;
  return `${nextYear}-${String(nextMonth).padStart(2, "0")}-01`;
};
