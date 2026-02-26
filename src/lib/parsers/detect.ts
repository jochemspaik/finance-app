import type { CsvFormat } from './types.ts';

export function detectFormat(csv: string): CsvFormat {
  const clean = csv.replace(/^\uFEFF/, '');
  const firstLine = clean.split('\n')[0]?.trim();

  if (!firstLine) {
    throw new Error('Empty CSV input');
  }

  if (firstLine.includes('Interest Date')) {
    return 'bunq';
  }

  throw new Error('Onbekend CSV-formaat. Alleen Bunq bestanden worden ondersteund.');
}
