import { eq, isNull, desc, sql } from 'drizzle-orm';
import * as schema from './db/schema.ts';
import type { Database } from './db/index.ts';

export function categorizeTransaction(db: Database, description: string): number | null {
  const rules = db.select()
    .from(schema.categorizationRules)
    .orderBy(desc(schema.categorizationRules.hitCount))
    .all();

  const descLower = description.toLowerCase();

  for (const rule of rules) {
    if (descLower.includes(rule.pattern.toLowerCase())) {
      // Increment hit count
      db.update(schema.categorizationRules)
        .set({ hitCount: sql`${schema.categorizationRules.hitCount} + 1` })
        .where(eq(schema.categorizationRules.id, rule.id))
        .run();

      return rule.categoryId;
    }
  }

  return null;
}

export function applyCategorizationRules(db: Database): void {
  // Get uncategorized transactions
  const uncategorized = db.select()
    .from(schema.transactions)
    .where(isNull(schema.transactions.categoryId))
    .all();

  // Get rules sorted by hit_count DESC
  const rules = db.select()
    .from(schema.categorizationRules)
    .orderBy(desc(schema.categorizationRules.hitCount))
    .all();

  for (const tx of uncategorized) {
    const descLower = tx.description.toLowerCase();

    for (const rule of rules) {
      if (descLower.includes(rule.pattern.toLowerCase())) {
        // Assign category
        db.update(schema.transactions)
          .set({ categoryId: rule.categoryId })
          .where(eq(schema.transactions.id, tx.id))
          .run();

        // Increment hit count
        db.update(schema.categorizationRules)
          .set({ hitCount: sql`${schema.categorizationRules.hitCount} + 1` })
          .where(eq(schema.categorizationRules.id, rule.id))
          .run();

        break; // First match wins
      }
    }
  }
}

export function createRuleFromCorrection(db: Database, pattern: string, categoryId: number): void {
  try {
    db.insert(schema.categorizationRules).values({
      pattern: pattern.toLowerCase(),
      matchType: 'contains',
      categoryId,
      source: 'user_correction',
      hitCount: 0,
    }).run();
  } catch {
    // Unique constraint violation — rule already exists, ignore
  }
}
