import { eq, isNull, desc, sql } from 'drizzle-orm';
import * as schema from './db/schema.ts';
import type { Db } from './db/index.ts';

export type Rule = typeof schema.categorizationRules.$inferSelect;

export function loadRules(db: Db): Rule[] {
  return db.select()
    .from(schema.categorizationRules)
    .orderBy(desc(schema.categorizationRules.hitCount))
    .all();
}

export function matchRule(description: string, rules: Rule[]): { categoryId: number; ruleId: number } | null {
  const descLower = description.toLowerCase();
  for (const rule of rules) {
    if (descLower.includes(rule.pattern.toLowerCase())) {
      return { categoryId: rule.categoryId, ruleId: rule.id };
    }
  }
  return null;
}

export function categorizeTransaction(db: Db, description: string, preloadedRules?: Rule[]): number | null {
  const rules = preloadedRules ?? loadRules(db);
  const match = matchRule(description, rules);

  if (match) {
    db.update(schema.categorizationRules)
      .set({ hitCount: sql`${schema.categorizationRules.hitCount} + 1` })
      .where(eq(schema.categorizationRules.id, match.ruleId))
      .run();
    return match.categoryId;
  }

  return null;
}

export function applyCategorizationRules(db: Db): void {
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

export function createRuleFromCorrection(db: Db, pattern: string, categoryId: number): void {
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
