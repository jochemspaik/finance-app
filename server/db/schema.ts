import { sql } from 'drizzle-orm';
import { sqliteTable, text, integer, real, uniqueIndex, index } from 'drizzle-orm/sqlite-core';

export const categories = sqliteTable('categories', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  name: text('name').notNull(),
  color: text('color'),
  isFixed: integer('is_fixed').notNull().default(0), // 1 = vaste last, 0 = variabel
  createdAt: text('created_at').default(sql`(CURRENT_TIMESTAMP)`).notNull(),
});

export const imports = sqliteTable('imports', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  filename: text('filename').notNull(),
  sourceFormat: text('source_format').notNull(), // 'bunq'
  sourceAccount: text('source_account').notNull(), // 'bunq-prive'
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

// --- Sync logs ---

export const syncLogs = sqliteTable('sync_logs', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  source: text('source').notNull(), // 'bunq'
  status: text('status').notNull(), // 'success' | 'error'
  transactionsFetched: integer('transactions_fetched'),
  errorMessage: text('error_message'),
  createdAt: text('created_at').default(sql`(CURRENT_TIMESTAMP)`).notNull(),
});

// --- V3: Financieel Cockpit ---

// Goals/pots — tracks financial targets
// Fields used per type:
//   buffer:     targetCents, currentCents
//   debt:       targetCents (0), currentCents, monthlyPaymentCents, interestRate
//   saving:     targetCents (optional), currentCents, monthlyTargetCents
//   pension:    monthlyTargetCents
//   investment: currentCents only
export const goals = sqliteTable('goals', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  name: text('name').notNull(),
  type: text('type').notNull(), // 'buffer' | 'debt' | 'saving' | 'pension' | 'investment'
  targetCents: integer('target_cents'),
  currentCents: integer('current_cents').notNull().default(0),
  monthlyTargetCents: integer('monthly_target_cents'), // for saving/pension: desired monthly contribution
  monthlyPaymentCents: integer('monthly_payment_cents'), // for debt: mandatory monthly payment
  interestRate: real('interest_rate'), // for debt: annual rate as percentage (e.g. 2.95)
  priority: integer('priority').notNull().default(0), // lower = higher priority
  icon: text('icon'), // emoji
  createdAt: text('created_at').default(sql`(CURRENT_TIMESTAMP)`).notNull(),
});

// Monthly snapshots of goal standings
export const goalSnapshots = sqliteTable('goal_snapshots', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  goalId: integer('goal_id').notNull().references(() => goals.id, { onDelete: 'cascade' }),
  month: text('month').notNull(), // 'YYYY-MM'
  amountCents: integer('amount_cents').notNull(),
  createdAt: text('created_at').default(sql`(CURRENT_TIMESTAMP)`).notNull(),
}, (table) => [
  uniqueIndex('goal_snapshots_goal_month_unique').on(table.goalId, table.month),
]);

// Monthly plans — budget planning per month
export const monthlyPlans = sqliteTable('monthly_plans', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  month: text('month').notNull(),
  plannedVariableBudgetCents: integer('planned_variable_budget_cents'),
  notes: text('notes'),
  closedAt: text('closed_at'),
  createdAt: text('created_at').default(sql`(CURRENT_TIMESTAMP)`).notNull(),
}, (table) => [
  uniqueIndex('monthly_plans_month_unique').on(table.month),
]);

