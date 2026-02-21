import { createHash } from 'crypto';
import { eq } from 'drizzle-orm';
import * as schema from './db/schema.ts';
import { categorizeTransaction } from './categorize.ts';
import type { NormalizedTransaction } from '../src/lib/parsers/types.ts';

interface ImportResult {
  imported: number;
  skipped: number;
  errors: Array<{ row: number; message: string }>;
}

function hashDedup(input: string): string {
  return createHash('sha256').update(input).digest('hex');
}

export function importTransactions(
  db: any,
  transactions: NormalizedTransaction[],
  filename: string,
  sourceFormat: string,
  sourceAccount: string,
): ImportResult {
  let imported = 0;
  let skipped = 0;
  const errors: ImportResult['errors'] = [];

  // Create import record first (outside transaction so we have the ID)
  const importRecord = db.insert(schema.imports).values({
    filename,
    sourceFormat,
    sourceAccount,
    rowsImported: 0,
    rowsSkipped: 0,
  }).returning().all();

  const importId = importRecord[0].id;

  for (let i = 0; i < transactions.length; i++) {
    const tx = transactions[i];
    const dedupHash = hashDedup(tx.dedupInput);

    try {
      // Check if already exists
      const existing = db.select({ id: schema.transactions.id })
        .from(schema.transactions)
        .where(eq(schema.transactions.dedupHash, dedupHash))
        .all();

      if (existing.length > 0) {
        skipped++;
        continue;
      }

      const categoryId = categorizeTransaction(db, tx.description);

      db.insert(schema.transactions).values({
        date: tx.date,
        description: tx.description,
        amountCents: tx.amountCents,
        currency: tx.currency,
        sourceAccount: tx.sourceAccount,
        categoryId,
        dedupHash,
        rawData: tx.rawData,
        importId,
      }).run();

      imported++;
    } catch (err) {
      errors.push({
        row: i + 2,
        message: err instanceof Error ? err.message : String(err),
      });
    }
  }

  // Update import record with final counts
  db.update(schema.imports)
    .set({ rowsImported: imported, rowsSkipped: skipped })
    .where(eq(schema.imports.id, importId))
    .run();

  return { imported, skipped, errors };
}
