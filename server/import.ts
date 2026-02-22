import { createHash } from 'crypto';
import { eq } from 'drizzle-orm';
import * as schema from './db/schema.ts';
import { matchRule, loadRules } from './categorize.ts';
import type { Db } from './db/index.ts';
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
  db: Db,
  transactions: NormalizedTransaction[],
  filename: string,
  sourceFormat: string,
  sourceAccount: string,
): ImportResult {
  // Load rules once before the transaction loop
  const rules = loadRules(db);

  return db.transaction((tx) => {
    let imported = 0;
    let skipped = 0;
    const errors: ImportResult['errors'] = [];

    const importRecord = tx.insert(schema.imports).values({
      filename,
      sourceFormat,
      sourceAccount,
      rowsImported: 0,
      rowsSkipped: 0,
    }).returning().all();

    const importId = importRecord[0].id;

    for (let i = 0; i < transactions.length; i++) {
      const t = transactions[i];
      const dedupHash = hashDedup(t.dedupInput);

      try {
        const existing = tx.select({ id: schema.transactions.id })
          .from(schema.transactions)
          .where(eq(schema.transactions.dedupHash, dedupHash))
          .all();

        if (existing.length > 0) {
          skipped++;
          continue;
        }

        const match = matchRule(t.description, rules);
        const categoryId = match?.categoryId ?? null;

        tx.insert(schema.transactions).values({
          date: t.date,
          description: t.description,
          amountCents: t.amountCents,
          currency: t.currency,
          sourceAccount: t.sourceAccount,
          categoryId,
          dedupHash,
          rawData: t.rawData,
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
    tx.update(schema.imports)
      .set({ rowsImported: imported, rowsSkipped: skipped })
      .where(eq(schema.imports.id, importId))
      .run();

    return { imported, skipped, errors };
  });
}
