import type { CsvFormat } from './types.ts';

export function detectFormat(csv: string): CsvFormat {
  const clean = csv.replace(/^\uFEFF/, '');
  const firstLine = clean.split('\n')[0]?.trim();

  if (!firstLine) {
    throw new Error('Empty CSV input');
  }

  if (firstLine.includes('Date started (UTC)')) {
    return 'revolut';
  }

  if (firstLine.includes('Interest Date')) {
    return 'bunq';
  }

  throw new Error('Onbekend CSV-formaat. Alleen Revolut en Bunq bestanden worden ondersteund.');
}
