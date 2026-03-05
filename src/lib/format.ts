export const formatEuro = (cents: number): string =>
  new Intl.NumberFormat('nl-NL', { style: 'currency', currency: 'EUR' })
    .format(cents / 100);

export const formatEuroCompact = (cents: number): string =>
  new Intl.NumberFormat('nl-NL', {
    style: 'currency', currency: 'EUR',
    minimumFractionDigits: 0, maximumFractionDigits: 0,
  }).format(cents / 100);

export function formatMonth(m: string): string {
  const [year, month] = m.split('-');
  const date = new Date(parseInt(year), parseInt(month) - 1);
  return date.toLocaleDateString('nl-NL', { month: 'long', year: 'numeric' });
}

export function formatMonthShort(m: string): string {
  const [year, month] = m.split('-');
  const date = new Date(parseInt(year), parseInt(month) - 1);
  return date.toLocaleDateString('nl-NL', { month: 'short' });
}

/** Extract the counterparty name (before " - ") from a transaction description */
export function extractCounterparty(description: string): string {
  const i = description.indexOf(' - ');
  return (i >= 0 ? description.slice(0, i) : description).trim().toLowerCase();
}

/** Format a date string (YYYY-MM-DD) as Dutch short date (e.g. "3 feb") */
export function formatDateShort(dateStr: string): string {
  const date = new Date(dateStr + 'T00:00:00');
  return date.toLocaleDateString('nl-NL', { day: 'numeric', month: 'short' });
}

/** Read a CSS custom property value from :root */
export function cssVar(name: string, fallback: string): string {
  if (typeof document === 'undefined') return fallback;
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
}

/** Goal type → CSS color for progress bars and charts */
export function goalTypeColor(type: string): string {
  switch (type) {
    case 'buffer': return cssVar('--color-positive', '#34d399');
    case 'debt': return cssVar('--color-warning', '#facc15');
    case 'saving': return cssVar('--color-chart-neutral', '#60a5fa');
    case 'pension': return 'oklch(0.70 0.12 300)';
    case 'investment': return 'oklch(0.72 0.12 185)';
    default: return cssVar('--color-positive', '#34d399');
  }
}
