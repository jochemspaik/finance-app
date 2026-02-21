import Papa from 'papaparse';
import type { NormalizedTransaction, ParseResult } from './types.ts';
import { parseAmountToCents } from './amount.ts';

interface BunqRow {
  Date: string;
  'Interest Date': string;
  Amount: string;
  Account: string;
  Counterparty: string;
  Name: string;
  Description: string;
}

function buildDescription(name: string, description: string): string {
  const n = name?.trim() || '';
  const d = description?.trim() || '';
  if (n && d) return `${n} - ${d}`;
  return n || d || '';
}

export function parseBunq(csv: string): ParseResult {
  const clean = csv.replace(/^\uFEFF/, '');

  const parsed = Papa.parse<BunqRow>(clean, {
    header: true,
    skipEmptyLines: true,
    dynamicTyping: false,
  });

  const transactions: NormalizedTransaction[] = [];
  const errors: ParseResult['errors'] = [];

  for (let i = 0; i < parsed.data.length; i++) {
    const row = parsed.data[i];
    const rowNum = i + 2; // 1-indexed + header row

    try {
      const amount = row.Amount;
      if (!amount && amount !== '0') {
        throw new Error('Missing Amount field');
      }

      const counterparty = row.Counterparty?.trim() || '';

      const tx: NormalizedTransaction = {
        date: row.Date,
        description: buildDescription(row.Name, row.Description),
        amountCents: parseAmountToCents(amount, 'comma-decimal'),
        currency: 'EUR',
        sourceAccount: 'bunq-prive',
        dedupInput: `bunq:${row.Date}:${amount}:${counterparty}:${row.Name || ''}`,
        rawData: JSON.stringify(row),
        counterpartyIban: counterparty || undefined,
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
