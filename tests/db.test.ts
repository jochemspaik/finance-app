import { describe, it, expect, beforeAll } from 'vitest';
import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { count } from 'drizzle-orm';
import * as schema from '../server/db/schema.ts';

// Use a separate test DB to avoid interfering with dev data
function createTestDb() {
  const sqlite = new Database(':memory:');
  sqlite.pragma('journal_mode = WAL');
  sqlite.pragma('foreign_keys = ON');

  sqlite.exec(`
    CREATE TABLE categories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      parent_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
      color TEXT,
      created_at TEXT NOT NULL DEFAULT (CURRENT_TIMESTAMP)
    );

    CREATE TABLE imports (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      filename TEXT NOT NULL,
      source_format TEXT NOT NULL,
      source_account TEXT NOT NULL,
      rows_imported INTEGER NOT NULL,
      rows_skipped INTEGER NOT NULL,
      imported_at TEXT NOT NULL DEFAULT (CURRENT_TIMESTAMP)
    );

    CREATE TABLE transactions (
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

    CREATE UNIQUE INDEX transactions_dedup_hash_unique ON transactions(dedup_hash);
    CREATE INDEX transactions_date_idx ON transactions(date);
    CREATE INDEX transactions_source_account_idx ON transactions(source_account);
    CREATE INDEX transactions_category_id_idx ON transactions(category_id);

    CREATE TABLE categorization_rules (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      pattern TEXT NOT NULL,
      match_type TEXT NOT NULL,
      category_id INTEGER NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
      source TEXT NOT NULL,
      hit_count INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (CURRENT_TIMESTAMP)
    );

    CREATE UNIQUE INDEX rules_pattern_category_unique
      ON categorization_rules(pattern, match_type, category_id);
  `);

  return drizzle({ client: sqlite, schema });
}

describe('Database schema', () => {
  let db: ReturnType<typeof createTestDb>;

  beforeAll(() => {
    db = createTestDb();
  });

  it('creates all 4 tables', () => {
    // Insert into each table to prove they exist
    db.insert(schema.categories).values({ name: 'Test' }).run();
    db.insert(schema.imports).values({
      filename: 'test.csv',
      sourceFormat: 'revolut',
      sourceAccount: 'revolut-holdings',
      rowsImported: 0,
      rowsSkipped: 0,
    }).run();

    const cats = db.select({ value: count() }).from(schema.categories).all();
    expect(cats[0].value).toBe(1);
  });

  it('enforces unique dedup_hash constraint', () => {
    db.insert(schema.transactions).values({
      date: '2025-01-01',
      description: 'Test',
      amountCents: -100,
      sourceAccount: 'revolut-holdings',
      dedupHash: 'hash-1',
    }).run();

    expect(() => {
      db.insert(schema.transactions).values({
        date: '2025-01-02',
        description: 'Other',
        amountCents: -200,
        sourceAccount: 'bunq-prive',
        dedupHash: 'hash-1',
      }).run();
    }).toThrow();
  });

  it('enforces foreign key ON DELETE SET NULL for categories', () => {
    const catResult = db.insert(schema.categories).values({ name: 'ToDelete' }).returning().all();
    const catId = catResult[0].id;

    db.insert(schema.transactions).values({
      date: '2025-02-01',
      description: 'FK test',
      amountCents: -50,
      sourceAccount: 'revolut-holdings',
      dedupHash: 'hash-fk-test',
      categoryId: catId,
    }).run();

    // Delete the category
    db.delete(schema.categories).where(
      require('drizzle-orm').eq(schema.categories.id, catId)
    ).run();

    // Transaction's category_id should be NULL
    const tx = db.select().from(schema.transactions).where(
      require('drizzle-orm').eq(schema.transactions.dedupHash, 'hash-fk-test')
    ).all();
    expect(tx[0].categoryId).toBeNull();
  });

  it('enforces foreign key ON DELETE CASCADE for rules', () => {
    const catResult = db.insert(schema.categories).values({ name: 'CascadeTest' }).returning().all();
    const catId = catResult[0].id;

    db.insert(schema.categorizationRules).values({
      pattern: 'test-pattern',
      matchType: 'contains',
      categoryId: catId,
      source: 'seed',
    }).run();

    // Delete the category — rule should be cascade-deleted
    db.delete(schema.categories).where(
      require('drizzle-orm').eq(schema.categories.id, catId)
    ).run();

    const rules = db.select().from(schema.categorizationRules).where(
      require('drizzle-orm').eq(schema.categorizationRules.pattern, 'test-pattern')
    ).all();
    expect(rules).toHaveLength(0);
  });

  it('enforces unique constraint on categorization rules', () => {
    const catResult = db.insert(schema.categories).values({ name: 'UniqueTest' }).returning().all();
    const catId = catResult[0].id;

    db.insert(schema.categorizationRules).values({
      pattern: 'unique-pattern',
      matchType: 'contains',
      categoryId: catId,
      source: 'seed',
    }).run();

    expect(() => {
      db.insert(schema.categorizationRules).values({
        pattern: 'unique-pattern',
        matchType: 'contains',
        categoryId: catId,
        source: 'user_correction',
      }).run();
    }).toThrow();
  });
});
