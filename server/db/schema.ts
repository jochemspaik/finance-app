import { sql } from 'drizzle-orm';
import { sqliteTable, text, integer, uniqueIndex, index, type AnySQLiteColumn } from 'drizzle-orm/sqlite-core';

export const categories = sqliteTable('categories', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  name: text('name').notNull(),
  parentId: integer('parent_id').references((): AnySQLiteColumn => categories.id, { onDelete: 'set null' }),
  color: text('color'),
  createdAt: text('created_at').default(sql`(CURRENT_TIMESTAMP)`).notNull(),
});

export const imports = sqliteTable('imports', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  filename: text('filename').notNull(),
  sourceFormat: text('source_format').notNull(), // 'revolut' | 'bunq'
  sourceAccount: text('source_account').notNull(), // 'revolut-holdings' | 'bunq-prive'
  rowsImported: integer('rows_imported').notNull(),
  rowsSkipped: integer('rows_skipped').notNull(),
  importedAt: text('imported_at').default(sql`(CURRENT_TIMESTAMP)`).notNull(),
});

export const transactions = sqliteTable('transactions', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  date: text('date').notNull(),
  description: text('description').notNull(),
  amountCents: integer('amount_cents').notNull(),
  currency: text('currency').notNull().default('EUR'),
  sourceAccount: text('source_account').notNull(),
  categoryId: integer('category_id').references(() => categories.id, { onDelete: 'set null' }),
  dedupHash: text('dedup_hash').notNull(),
  rawData: text('raw_data'), // JSON.stringify() of original CSV row
  importId: integer('import_id').references(() => imports.id, { onDelete: 'set null' }),
  createdAt: text('created_at').default(sql`(CURRENT_TIMESTAMP)`).notNull(),
}, (table) => [
  uniqueIndex('transactions_dedup_hash_unique').on(table.dedupHash),
  index('transactions_date_idx').on(table.date),
  index('transactions_source_account_idx').on(table.sourceAccount),
  index('transactions_category_id_idx').on(table.categoryId),
]);

export const categorizationRules = sqliteTable('categorization_rules', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  pattern: text('pattern').notNull(),
  matchType: text('match_type').notNull(), // 'contains'
  categoryId: integer('category_id').notNull().references(() => categories.id, { onDelete: 'cascade' }),
  source: text('source').notNull(), // 'user_correction' | 'seed'
  hitCount: integer('hit_count').notNull().default(0),
  createdAt: text('created_at').default(sql`(CURRENT_TIMESTAMP)`).notNull(),
}, (table) => [
  uniqueIndex('rules_pattern_category_unique').on(table.pattern, table.matchType, table.categoryId),
]);

// Type helpers
export type InsertTransaction = typeof transactions.$inferInsert;
export type SelectTransaction = typeof transactions.$inferSelect;
export type InsertCategory = typeof categories.$inferInsert;
export type SelectCategory = typeof categories.$inferSelect;
export type InsertCategorizationRule = typeof categorizationRules.$inferInsert;
export type SelectCategorizationRule = typeof categorizationRules.$inferSelect;
