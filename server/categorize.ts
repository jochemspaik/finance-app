import { eq, isNull, desc, sql, ne, like, and } from 'drizzle-orm';
import * as schema from './db/schema.ts';
import type { Db } from './db/index.ts';

const SIMILAR_MAX_RESULTS = 50;
const MIN_COUNTERPARTY_LENGTH = 3;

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

/** Extract the counterparty name (before " - ") from a transaction description */
export function extractCounterparty(description: string): string {
  const separatorIndex = description.indexOf(' - ');
  const raw = separatorIndex >= 0 ? description.slice(0, separatorIndex) : description;
  return raw.trim().toLowerCase();
}

/** Find uncategorized transactions with the same counterparty */
export function findSimilarUncategorized(
  db: Db,
  description: string,
  excludeId: number,
): { id: number; description: string; amountCents: number; date: string }[] {
  const counterparty = extractCounterparty(description);

  if (counterparty.length < MIN_COUNTERPARTY_LENGTH) return [];

  return db.select({
    id: schema.transactions.id,
    description: schema.transactions.description,
    amountCents: schema.transactions.amountCents,
    date: schema.transactions.date,
  })
    .from(schema.transactions)
    .where(
      and(
        isNull(schema.transactions.categoryId),
        ne(schema.transactions.id, excludeId),
        like(sql`LOWER(${schema.transactions.description})`, `%${counterparty}%`),
      ),
    )
    .orderBy(desc(schema.transactions.date))
    .limit(SIMILAR_MAX_RESULTS)
    .all();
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
