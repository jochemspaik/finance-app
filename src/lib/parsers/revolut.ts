import Papa from 'papaparse';
import type { NormalizedTransaction, ParseResult } from './types.ts';
import { parseAmountToCents } from './amount.ts';

interface RevolutRow {
  'Date started (UTC)': string;
  'Date completed (UTC)': string;
  ID: string;
  Type: string;
  State: string;
  Description: string;
  Amount: string;
  Currency: string;
  'Payment currency': string;
  'Beneficiary IBAN': string;
  [key: string]: string;
}

export function parseRevolut(csv: string): ParseResult {
  const clean = csv.replace(/^\uFEFF/, '');

  const parsed = Papa.parse<RevolutRow>(clean, {
    header: true,
    skipEmptyLines: true,
    dynamicTyping: false,
  });

  const transactions: NormalizedTransaction[] = [];
  const errors: ParseResult['errors'] = [];

  for (let i = 0; i < parsed.data.length; i++) {
    const row = parsed.data[i];
    const rowNum = i + 2; // 1-indexed + header row

    if (row.State !== 'COMPLETED') continue;

    try {
      const amount = row.Amount;
      if (!amount && amount !== '0') {
        throw new Error('Missing Amount field');
      }

      const tx: NormalizedTransaction = {
        date: row['Date started (UTC)'],
        description: row.Description || '',
        amountCents: parseAmountToCents(amount, 'dot-decimal'),
        currency: row['Payment currency'] || 'EUR',
        sourceAccount: 'revolut-holdings',
        dedupInput: `revolut:${row.ID}`,
        rawData: JSON.stringify(row),
        counterpartyIban: row['Beneficiary IBAN'] || undefined,
      };

      transactions.push(tx);
    } catch (err) {
      errors.push({
        row: rowNum,
        message: err instanceof Error ? err.message : String(err),
      });
    }
  }

  return { transactions, errors };
}
