import { describe, it, expect, beforeEach } from 'vitest';
import { count } from 'drizzle-orm';
import { createTestDb, type TestDb } from './helpers/testDb.ts';
import { importTransactions } from '../server/import.ts';
import * as schema from '../server/db/schema.ts';
import type { NormalizedTransaction } from '../src/lib/parsers/types.ts';

function makeTx(overrides: Partial<NormalizedTransaction> = {}): NormalizedTransaction {
  return {
    date: '2025-01-01',
    description: 'Test Purchase',
    amountCents: -1000,
    currency: 'EUR',
    sourceAccount: 'revolut-holdings',
    dedupInput: `revolut:${Math.random()}`,
    rawData: '{}',
    ...overrides,
  };
}

describe('importTransactions', () => {
  let db: TestDb;

  beforeEach(() => {
    db = createTestDb();
  });

  it('imports new transactions and returns count', () => {
    const txs = [makeTx(), makeTx(), makeTx()];
    const result = importTransactions(db, txs, 'test.csv', 'revolut', 'revolut-holdings');

    expect(result.imported).toBe(3);
    expect(result.skipped).toBe(0);
    expect(result.errors).toHaveLength(0);

    const rows = db.select({ value: count() }).from(schema.transactions).all();
    expect(rows[0].value).toBe(3);
  });

  it('skips duplicates based on dedup_hash', () => {
    const tx1 = makeTx({ dedupInput: 'revolut:same-id' });
    const tx2 = makeTx({ dedupInput: 'revolut:same-id' });

    const result1 = importTransactions(db, [tx1], 'file1.csv', 'revolut', 'revolut-holdings');
    expect(result1.imported).toBe(1);

    const result2 = importTransactions(db, [tx2], 'file2.csv', 'revolut', 'revolut-holdings');
    expect(result2.imported).toBe(0);
    expect(result2.skipped).toBe(1);

    const rows = db.select({ value: count() }).from(schema.transactions).all();
    expect(rows[0].value).toBe(1);
  });

  it('handles re-import of same file (all skipped)', () => {
    const txs = [
      makeTx({ dedupInput: 'revolut:a' }),
      makeTx({ dedupInput: 'revolut:b' }),
    ];

    importTransactions(db, txs, 'same.csv', 'revolut', 'revolut-holdings');
    const result = importTransactions(db, txs, 'same.csv', 'revolut', 'revolut-holdings');

    expect(result.imported).toBe(0);
    expect(result.skipped).toBe(2);
  });

  it('creates import record', () => {
    const txs = [makeTx(), makeTx()];
    importTransactions(db, txs, 'myfile.csv', 'revolut', 'revolut-holdings');

    const imports = db.select().from(schema.imports).all();
    expect(imports).toHaveLength(1);
    expect(imports[0].filename).toBe('myfile.csv');
    expect(imports[0].sourceFormat).toBe('revolut');
    expect(imports[0].sourceAccount).toBe('revolut-holdings');
    expect(imports[0].rowsImported).toBe(2);
    expect(imports[0].rowsSkipped).toBe(0);
  });

  it('links transactions to import record', () => {
    const txs = [makeTx()];
    importTransactions(db, txs, 'linked.csv', 'revolut', 'revolut-holdings');

    const rows = db.select().from(schema.transactions).all();
    expect(rows[0].importId).toBe(1);
  });

  it('stores correct dedup hash', () => {
    const tx = makeTx({ dedupInput: 'revolut:known-id' });
    importTransactions(db, [tx], 'test.csv', 'revolut', 'revolut-holdings');

    const rows = db.select().from(schema.transactions).all();
    expect(rows[0].dedupHash).toBeTruthy();
    expect(rows[0].dedupHash.length).toBe(64); // SHA-256 hex
  });

  it('stores raw data as JSON string', () => {
    const rawObj = { ID: 'abc', Amount: '-5.00' };
    const tx = makeTx({ rawData: JSON.stringify(rawObj) });
    importTransactions(db, [tx], 'test.csv', 'revolut', 'revolut-holdings');

    const rows = db.select().from(schema.transactions).all();
    expect(JSON.parse(rows[0].rawData!)).toEqual(rawObj);
  });

  it('roundtrip: normalized tx → insert → query back → verify fields', () => {
    const tx = makeTx({
      date: '2025-06-15',
      description: 'Albert Heijn',
      amountCents: -4599,
      currency: 'EUR',
      sourceAccount: 'bunq-prive',
      dedupInput: 'bunq:2025-06-15:-45,99:NL12RABO:Albert Heijn',
      rawData: '{"Name":"Albert Heijn"}',
    });

    importTransactions(db, [tx], 'bunq.csv', 'bunq', 'bunq-prive');

    const rows = db.select().from(schema.transactions).all();
    expect(rows).toHaveLength(1);
    expect(rows[0].date).toBe('2025-06-15');
    expect(rows[0].description).toBe('Albert Heijn');
    expect(rows[0].amountCents).toBe(-4599);
    expect(rows[0].currency).toBe('EUR');
    expect(rows[0].sourceAccount).toBe('bunq-prive');
    expect(rows[0].categoryId).toBeNull();
  });
});
