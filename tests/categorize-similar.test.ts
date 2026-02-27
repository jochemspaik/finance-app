import { describe, it, expect, beforeEach } from 'vitest';
import { createTestDb, type TestDb } from './helpers/testDb.ts';
import { extractCounterparty, findSimilarUncategorized } from '../server/categorize.ts';
import * as schema from '../server/db/schema.ts';

describe('extractCounterparty', () => {
  it('extracts name before " - " separator', () => {
    expect(extractCounterparty('Albert Heijn - Betaling met pin')).toBe('albert heijn');
  });

  it('returns full description lowercased when no separator', () => {
    expect(extractCounterparty('iDEAL betaling')).toBe('ideal betaling');
  });

  it('handles multiple " - " separators (takes first part only)', () => {
    expect(extractCounterparty('Jumbo - Store 123 - Amsterdam')).toBe('jumbo');
  });

  it('trims whitespace', () => {
    expect(extractCounterparty('  Albert Heijn  -  Betaling  ')).toBe('albert heijn');
  });

  it('handles empty string', () => {
    expect(extractCounterparty('')).toBe('');
  });
});

describe('findSimilarUncategorized', () => {
  let db: TestDb;
  let catId: number;

  beforeEach(() => {
    db = createTestDb();
    catId = db.insert(schema.categories).values({ name: 'Boodschappen', color: '#4ade80' }).returning().get().id;
  });

  function insertTx(description: string, categoryId: number | null = null): number {
    return db.insert(schema.transactions).values({
      date: '2026-02-15',
      description,
      amountCents: -1250,
      currency: 'EUR',
      sourceAccount: 'bunq-prive',
      dedupHash: `hash-${Math.random()}`,
      categoryId,
    }).returning().get().id;
  }

  it('finds uncategorized transactions with same counterparty', () => {
    const editedId = insertTx('Albert Heijn - Betaling met pin', catId);
    insertTx('Albert Heijn - iDEAL');
    insertTx('Albert Heijn - Contactloos');

    const similar = findSimilarUncategorized(db, 'Albert Heijn - Betaling met pin', editedId);
    expect(similar).toHaveLength(2);
  });

  it('excludes the specified transaction ID', () => {
    const editedId = insertTx('Albert Heijn - Betaling met pin');
    insertTx('Albert Heijn - iDEAL');

    const similar = findSimilarUncategorized(db, 'Albert Heijn - Betaling met pin', editedId);
    expect(similar.every(s => s.id !== editedId)).toBe(true);
  });

  it('excludes already-categorized transactions', () => {
    const editedId = insertTx('Albert Heijn - Betaling met pin', catId);
    insertTx('Albert Heijn - iDEAL', catId); // already categorized
    insertTx('Albert Heijn - Contactloos'); // uncategorized

    const similar = findSimilarUncategorized(db, 'Albert Heijn - Betaling met pin', editedId);
    expect(similar).toHaveLength(1);
    expect(similar[0].description).toBe('Albert Heijn - Contactloos');
  });

  it('matches case-insensitively', () => {
    const editedId = insertTx('ALBERT HEIJN - PIN', catId);
    insertTx('albert heijn - ideal');

    const similar = findSimilarUncategorized(db, 'ALBERT HEIJN - PIN', editedId);
    expect(similar).toHaveLength(1);
  });

  it('returns empty array when no matches', () => {
    const editedId = insertTx('Albert Heijn - Betaling met pin', catId);
    insertTx('Jumbo - Betaling met pin');

    const similar = findSimilarUncategorized(db, 'Albert Heijn - Betaling met pin', editedId);
    expect(similar).toHaveLength(0);
  });

  it('returns empty array when counterparty is shorter than 3 chars', () => {
    const editedId = insertTx('AH - Betaling met pin', catId);
    insertTx('AH - iDEAL');

    const similar = findSimilarUncategorized(db, 'AH - Betaling met pin', editedId);
    expect(similar).toHaveLength(0);
  });

  it('uses full description as pattern when no separator', () => {
    const editedId = insertTx('iDEAL betaling', catId);
    insertTx('iDEAL betaling');

    const similar = findSimilarUncategorized(db, 'iDEAL betaling', editedId);
    expect(similar).toHaveLength(1);
  });

  it('returns results with correct fields', () => {
    const editedId = insertTx('Albert Heijn - PIN', catId);
    insertTx('Albert Heijn - iDEAL');

    const similar = findSimilarUncategorized(db, 'Albert Heijn - PIN', editedId);
    expect(similar).toHaveLength(1);
    expect(similar[0]).toHaveProperty('id');
    expect(similar[0]).toHaveProperty('description');
    expect(similar[0]).toHaveProperty('amountCents');
    expect(similar[0]).toHaveProperty('date');
  });

  it('caps results at 50', () => {
    const editedId = insertTx('Albert Heijn - PIN', catId);
    for (let i = 0; i < 60; i++) {
      insertTx(`Albert Heijn - Transaction ${i}`);
    }

    const similar = findSimilarUncategorized(db, 'Albert Heijn - PIN', editedId);
    expect(similar).toHaveLength(50);
  });
});
