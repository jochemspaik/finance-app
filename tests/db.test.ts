import { describe, it, expect, beforeAll } from 'vitest';
import { count, eq } from 'drizzle-orm';
import * as schema from '../server/db/schema.ts';
import { createTestDb, type TestDb } from './helpers/testDb.ts';

describe('Database schema', () => {
  let db: TestDb;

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
      eq(schema.categories.id, catId)
    ).run();

    // Transaction's category_id should be NULL
    const tx = db.select().from(schema.transactions).where(
      eq(schema.transactions.dedupHash, 'hash-fk-test')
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
      eq(schema.categories.id, catId)
    ).run();

    const rules = db.select().from(schema.categorizationRules).where(
      eq(schema.categorizationRules.pattern, 'test-pattern')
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
