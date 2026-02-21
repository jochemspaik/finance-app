export type NumberFormat = 'dot-decimal' | 'comma-decimal';

export function parseAmountToCents(raw: string, format: NumberFormat): number {
  const trimmed = raw.trim();
  if (!trimmed || trimmed === '-') return 0;

  let normalized: string;
  if (format === 'comma-decimal') {
    // Dutch: 1.321,00 → strip dots (thousands), comma→dot (decimal)
    normalized = trimmed.replace(/\./g, '').replace(',', '.');
  } else {
    // English: 1,500.50 → strip commas (thousands)
    normalized = trimmed.replace(/,/g, '');
  }

  const float = parseFloat(normalized);
  if (Number.isNaN(float)) throw new Error(`Cannot parse amount: "${raw}"`);

  return Math.round(float * 100) || 0; // || 0 converts -0 to 0
}
