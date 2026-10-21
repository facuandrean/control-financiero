/**
 * Utility functions for handling local dates without UTC timezone shift.
 */

/**
 * Robustly strips time components from ISO dates or SQLite datetime strings
 * formatted as 'YYYY-MM-DDTHH:MM:SS' or 'YYYY-MM-DD HH:MM:SS'.
 */
export const cleanDateString = (dateStr?: string | null): string => {
  if (!dateStr) return '';
  return dateStr.split(/[T ]/)[0];
};

/**
 * Returns a date formatted as 'YYYY-MM-DD' using local timezone (not UTC).
 * Avoids date offset issues caused by Date.toISOString() in UTC-3 (Argentina).
 */
export const getLocalDateString = (d: Date = new Date()): string => {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

/**
 * Adds N months to a 'YYYY-MM-DD' date string using local dates (no UTC shift).
 * If the day overflows the target month (e.g. Jan 31 + 1 month), it is clamped
 * to the last day of that month (Feb 28/29), mirroring the backend behaviour.
 */
export const addMonthsToDateString = (dateStr: string, monthsToAdd: number): string => {
  const clean = cleanDateString(dateStr);
  const [yearStr, monthStr, dayStr] = clean.split('-');
  const year = parseInt(yearStr, 10);
  const monthIndex = parseInt(monthStr, 10) - 1;
  const day = parseInt(dayStr, 10);

  if ([year, monthIndex, day].some(Number.isNaN) || monthsToAdd === 0) return clean;

  const lastDayOfTargetMonth = new Date(year, monthIndex + monthsToAdd + 1, 0).getDate();
  const target = new Date(year, monthIndex + monthsToAdd, Math.min(day, lastDayOfTargetMonth));
  return getLocalDateString(target);
};

/**
 * Formats a date string ('YYYY-MM-DD' or ISO string) to display format 'DD/MM/YYYY' (Argentine standard)
 */
export const formatDisplayDate = (dateStr?: string | null): string => {
  if (!dateStr) return '';
  const clean = cleanDateString(dateStr);
  const parts = clean.split('-');
  if (parts.length === 3 && parts[0].length === 4) {
    const [year, month, day] = parts;
    return `${day.padStart(2, '0')}/${month.padStart(2, '0')}/${year}`;
  }
  const d = new Date(dateStr);
  if (!isNaN(d.getTime())) {
    const day = String(d.getDate()).padStart(2, '0');
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const year = d.getFullYear();
    return `${day}/${month}/${year}`;
  }
  return dateStr;
};

/**
 * Formats a date string to 'DD/MM/YYYY HH:mm'
 */
export const formatDisplayDateTime = (dateStr?: string | null): string => {
  if (!dateStr) return '';
  const datePart = formatDisplayDate(dateStr);
  const timePart = dateStr.includes(' ')
    ? dateStr.split(' ')[1]
    : dateStr.includes('T')
    ? dateStr.split('T')[1]
    : null;

  if (timePart) {
    const [hours, minutes] = timePart.split(':');
    if (hours !== undefined && minutes !== undefined) {
      return `${datePart} ${hours.padStart(2, '0')}:${minutes.padStart(2, '0')}`;
    }
  }
  return datePart;
};
