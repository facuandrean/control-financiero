/**
 * Sorts select options alphabetically by label (Spanish locale, case/accent insensitive).
 */
export const sortOptionsByLabel = <T extends { label: string }>(options: T[]): T[] =>
  [...options].sort((a, b) => a.label.localeCompare(b.label, 'es', { sensitivity: 'base' }));
