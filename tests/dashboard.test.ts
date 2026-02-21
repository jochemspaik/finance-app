import { describe, it, expect, beforeEach } from 'vitest';
import { createTestDb, type TestDb } from './helpers/testDb.ts';
import { getDashboardData, getAvailableMonths } from '../server/dashboard.ts';
import * as schema from '../server/db/schema.ts';

describe('dashboard queries', () => {
  let db: TestDb;
  let groceryId: number;
  let diningId: number;
  let transferId: number;

  beforeEach(() => {
    db = createTestDb();

    // Seed categories
    groceryId = db.insert(schema.categories).values({ name: 'Boodschappen', color: '#4ade80' }).returning().all()[0].id;
    diningId = db.insert(schema.categories).values({ name: 'Uit eten', color: '#fb923c' }).returning().all()[0].id;
    transferId = db.insert(schema.categories).values({ name: 'Transfer', color: '#d1d5db' }).returning().all()[0].id;
  });

  function insertTx(date: string, amountCents: number, categoryId: number | null = null) {
    db.insert(schema.transactions).values({
      date,
      description: 'Test',
      amountCents,
      sourceAccount: 'bunq-prive',
      dedupHash: `hash-${Math.random()}`,
      categoryId,
    }).run();
  }

  describe('getDashboardData', () => {
    it('returns expenses and income totals for a month', () => {
      insertTx('2025-01-15', -5000, groceryId);
      insertTx('2025-01-20', -3000, diningId);
      insertTx('2025-01-01', 200000, null); // income

      const data = getDashboardData(db, '2025-01');
      expect(data.totalExpenses).toBe(-8000);
      expect(data.totalIncome).toBe(200000);
      expect(data.net).toBe(192000);
    });

    it('excludes Transfer category from totals', () => {
      insertTx('2025-01-15', -5000, groceryId);
      insertTx('2025-01-10', -100000, transferId); // should be excluded

      const data = getDashboardData(db, '2025-01');
      expect(data.totalExpenses).toBe(-5000);
      expect(data.categoryBreakdown.find(c => c.name === 'Transfer')).toBeUndefined();
    });

    it('returns category breakdown sorted by absolute amount', () => {
      insertTx('2025-01-15', -5000, groceryId);
      insertTx('2025-01-16', -3000, groceryId);
      insertTx('2025-01-20', -10000, diningId);

      const data = getDashboardData(db, '2025-01');
      expect(data.categoryBreakdown).toHaveLength(2);
      // Dining (-10000) should be first (largest absolute)
      expect(data.categoryBreakdown[0].name).toBe('Uit eten');
      expect(data.categoryBreakdown[0].totalCents).toBe(-10000);
      expect(data.categoryBreakdown[1].name).toBe('Boodschappen');
      expect(data.categoryBreakdown[1].totalCents).toBe(-8000);
    });

    it('includes uncategorized as separate entry', () => {
      insertTx('2025-01-15', -5000, null);
      insertTx('2025-01-20', -3000, groceryId);

      const data = getDashboardData(db, '2025-01');
      const uncategorized = data.categoryBreakdown.find(c => c.name === 'Uncategorized');
      expect(uncategorized).toBeDefined();
      expect(uncategorized!.totalCents).toBe(-5000);
    });

    it('returns empty data for month with no transactions', () => {
      const data = getDashboardData(db, '2025-06');
      expect(data.totalExpenses).toBe(0);
      expect(data.totalIncome).toBe(0);
      expect(data.net).toBe(0);
      expect(data.categoryBreakdown).toHaveLength(0);
    });

    it('only includes transactions from the specified month', () => {
      insertTx('2025-01-15', -5000, groceryId);
      insertTx('2025-02-15', -3000, diningId);

      const jan = getDashboardData(db, '2025-01');
      expect(jan.totalExpenses).toBe(-5000);

      const feb = getDashboardData(db, '2025-02');
      expect(feb.totalExpenses).toBe(-3000);
    });
  });

  describe('getAvailableMonths', () => {
    it('returns unique months with data, newest first', () => {
      insertTx('2025-01-15', -5000);
      insertTx('2025-01-20', -3000);
      insertTx('2025-03-10', -2000);

      const months = getAvailableMonths(db);
      expect(months).toEqual(['2025-03', '2025-01']);
    });

    it('returns empty array when no transactions', () => {
      const months = getAvailableMonths(db);
      expect(months).toEqual([]);
    });
  });
});
