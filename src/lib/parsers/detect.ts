import type { CsvFormat } from './types.ts';

const REVOLUT_MARKERS = ['Date started (UTC)', 'Date completed (UTC)', 'ID'];
const BUNQ_MARKERS = ['Date', 'Interest Date', 'Amount', 'Counterparty'];

export function detectFormat(csv: string): CsvFormat {
  // Strip BOM
  const clean = csv.replace(/^\uFEFF/, '');
  const firstLine = clean.split('\n')[0]?.trim();

  if (!firstLine) {
    throw new Error('Empty CSV: no header row found');
  }

  // Strip quotes for comparison
  const headerNormalized = firstLine.replace(/"/g, '');

  if (REVOLUT_MARKERS.every(m => headerNormalized.includes(m))) {
    return 'revolut';
  }

  if (BUNQ_MARKERS.every(m => headerNormalized.includes(m))) {
    return 'bunq';
  }

  throw new Error(`Unknown CSV format. Headers found: ${firstLine}`);
}
