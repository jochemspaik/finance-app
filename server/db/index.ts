import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import * as schema from './schema.ts';

/**
 * Raw DDL shared between production DB and test helpers.
 * Uses IF NOT EXISTS so it's safe to run on an existing DB.
 */
export const DDL = `
  CREATE TABLE IF NOT EXISTS categories (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    color TEXT,
    is_fixed INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (CURRENT_TIMESTAMP)
  );

  CREATE TABLE IF NOT EXISTS imports (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    filename TEXT NOT NULL,
    source_format TEXT NOT NULL,
    source_account TEXT NOT NULL,
    rows_imported INTEGER NOT NULL,
    rows_skipped INTEGER NOT NULL,
    imported_at TEXT NOT NULL DEFAULT (CURRENT_TIMESTAMP)
  );

  CREATE TABLE IF NOT EXISTS transactions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    date TEXT NOT NULL,
    description TEXT NOT NULL,
    amount_cents INTEGER NOT NULL,
    currency TEXT NOT NULL DEFAULT 'EUR',
    source_account TEXT NOT NULL,
    category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
    dedup_hash TEXT NOT NULL,
    raw_data TEXT,
    import_id INTEGER REFERENCES imports(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL DEFAULT (CURRENT_TIMESTAMP)
  );

  CREATE UNIQUE INDEX IF NOT EXISTS transactions_dedup_hash_unique ON transactions(dedup_hash);
  CREATE INDEX IF NOT EXISTS transactions_date_idx ON transactions(date);
  CREATE INDEX IF NOT EXISTS transactions_source_account_idx ON transactions(source_account);
  CREATE INDEX IF NOT EXISTS transactions_category_id_idx ON transactions(category_id);

  CREATE TABLE IF NOT EXISTS categorization_rules (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    pattern TEXT NOT NULL,
    match_type TEXT NOT NULL,
    category_id INTEGER NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
    source TEXT NOT NULL,
    hit_count INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (CURRENT_TIMESTAMP)
  );

  CREATE UNIQUE INDEX IF NOT EXISTS rules_pattern_category_unique
    ON categorization_rules(pattern, match_type, category_id);

  CREATE TABLE IF NOT EXISTS sync_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    source TEXT NOT NULL,
    status TEXT NOT NULL,
    transactions_fetched INTEGER,
    error_message TEXT,
    created_at TEXT NOT NULL DEFAULT (CURRENT_TIMESTAMP)
  );

  CREATE TABLE IF NOT EXISTS goals (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    type TEXT NOT NULL,
    target_cents INTEGER,
    current_cents INTEGER NOT NULL DEFAULT 0,
    monthly_target_cents INTEGER,
    monthly_payment_cents INTEGER,
    interest_rate REAL,
    priority INTEGER NOT NULL DEFAULT 0,
    icon TEXT,
    created_at TEXT NOT NULL DEFAULT (CURRENT_TIMESTAMP)
  );

  CREATE TABLE IF NOT EXISTS goal_snapshots (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    goal_id INTEGER NOT NULL REFERENCES goals(id) ON DELETE CASCADE,
    month TEXT NOT NULL,
    amount_cents INTEGER NOT NULL,
    created_at TEXT NOT NULL DEFAULT (CURRENT_TIMESTAMP)
  );

  CREATE UNIQUE INDEX IF NOT EXISTS goal_snapshots_goal_month_unique
    ON goal_snapshots(goal_id, month);

  CREATE TABLE IF NOT EXISTS monthly_plans (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    month TEXT NOT NULL,
    planned_variable_budget_cents INTEGER,
    notes TEXT,
    closed_at TEXT,
    created_at TEXT NOT NULL DEFAULT (CURRENT_TIMESTAMP)
  );

  CREATE UNIQUE INDEX IF NOT EXISTS monthly_plans_month_unique
    ON monthly_plans(month);
`;

const sqlite = new Database(process.env.DB_PATH || 'finance.db');
sqlite.pragma('journal_mode = WAL');
sqlite.pragma('foreign_keys = ON');
sqlite.exec(DDL);

// Migrations: add columns that may be missing from older databases
const cols = sqlite.prepare("PRAGMA table_info('categories')").all() as { name: string }[];
if (!cols.some(c => c.name === 'is_fixed')) {
  sqlite.exec("ALTER TABLE categories ADD COLUMN is_fixed INTEGER NOT NULL DEFAULT 0");
}

export const db = drizzle({ client: sqlite, schema });
export type Db = typeof db;
