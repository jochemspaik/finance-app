import { describe, it, expect, beforeEach } from 'vitest';
import { createTestDb, type TestDb } from './helpers/testDb.ts';
import { getDashboardData, getAvailableMonths, getTrendData } from '../server/dashboard.ts';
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

  function insertTx(date: string, amountCents: number, categoryId: number | null = null, description = 'Test') {
    return db.insert(schema.transactions).values({
      date,
      description,
      amountCents,
      sourceAccount: 'bunq-prive',
      dedupHash: `hash-${Math.random()}`,
      categoryId,
    }).returning().all()[0];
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
      const uncategorized = data.categoryBreakdown.find(c => c.name === 'Ongecategoriseerd');
      expect(uncategorized).toBeDefined();
      expect(uncategorized!.totalCents).toBe(-5000);
    });

    it('returns empty data for month with no transactions', () => {
      const data = getDashboardData(db, '2025-06');
      expect(data.totalExpenses).toBe(0);
      expect(data.totalIncome).toBe(0);
      expect(data.net).toBe(0);
      expect(data.categoryBreakdown).toHaveLength(0);
      expect(data.topExpenses).toHaveLength(0);
      expect(data.uncategorizedCount).toBe(0);
    });

    it('only includes transactions from the specified month', () => {
      insertTx('2025-01-15', -5000, groceryId);
      insertTx('2025-02-15', -3000, diningId);

      const jan = getDashboardData(db, '2025-01');
      expect(jan.totalExpenses).toBe(-5000);

      const feb = getDashboardData(db, '2025-02');
      expect(feb.totalExpenses).toBe(-3000);
    });

    it('returns top 5 expenses sorted by largest amount', () => {
      insertTx('2025-01-01', -1000, groceryId, 'Small purchase');
      insertTx('2025-01-02', -5000, groceryId, 'Medium purchase');
      insertTx('2025-01-03', -10000, diningId, 'Restaurant');
      insertTx('2025-01-04', -2000, groceryId, 'Coffee');
      insertTx('2025-01-05', -8000, diningId, 'Big dinner');
      insertTx('2025-01-06', -500, groceryId, 'Snack');
      insertTx('2025-01-07', -15000, diningId, 'Party');

      const data = getDashboardData(db, '2025-01');
      expect(data.topExpenses).toHaveLength(5);
      // Sorted by most negative first
      expect(data.topExpenses[0].description).toBe('Party');
      expect(data.topExpenses[0].amountCents).toBe(-15000);
      expect(data.topExpenses[1].description).toBe('Restaurant');
      expect(data.topExpenses[4].description).toBe('Coffee');
    });

    it('topExpenses excludes Transfer category', () => {
      insertTx('2025-01-01', -5000, groceryId, 'Groceries');
      insertTx('2025-01-02', -100000, transferId, 'Account transfer');

      const data = getDashboardData(db, '2025-01');
      expect(data.topExpenses).toHaveLength(1);
      expect(data.topExpenses[0].description).toBe('Groceries');
    });

    it('returns uncategorizedCount for selected month only', () => {
      insertTx('2025-01-01', -5000, null);
      insertTx('2025-01-02', -3000, null);
      insertTx('2025-01-03', -2000, groceryId); // categorized
      insertTx('2025-02-01', -1000, null); // different month

      const jan = getDashboardData(db, '2025-01');
      expect(jan.uncategorizedCount).toBe(2);

      const feb = getDashboardData(db, '2025-02');
      expect(feb.uncategorizedCount).toBe(1);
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

  describe('getTrendData', () => {
    it('returns months in chronological order', () => {
      insertTx('2025-01-15', -5000, groceryId);
      insertTx('2025-02-15', -3000, diningId);
      insertTx('2025-03-15', -2000, groceryId);

      const trends = getTrendData(db, 6);
      expect(trends).toHaveLength(3);
      expect(trends[0].month).toBe('2025-01');
      expect(trends[1].month).toBe('2025-02');
      expect(trends[2].month).toBe('2025-03');
    });

    it('limits to requested month count', () => {
      insertTx('2025-01-15', -5000, groceryId);
      insertTx('2025-02-15', -3000, diningId);
      insertTx('2025-03-15', -2000, groceryId);
      insertTx('2025-04-15', -1000, diningId);

      const trends = getTrendData(db, 2);
      expect(trends).toHaveLength(2);
      // Should take the 2 most recent and reverse to chronological
      expect(trends[0].month).toBe('2025-03');
      expect(trends[1].month).toBe('2025-04');
    });

    it('aggregates expenses and income correctly per month', () => {
      insertTx('2025-01-10', -5000, groceryId);
      insertTx('2025-01-15', -3000, diningId);
      insertTx('2025-01-01', 200000, null); // income

      insertTx('2025-02-10', -10000, groceryId);
      insertTx('2025-02-01', 150000, null); // income

      const trends = getTrendData(db, 6);
      expect(trends).toHaveLength(2);

      expect(trends[0].month).toBe('2025-01');
      expect(trends[0].totalExpenses).toBe(-8000);
      expect(trends[0].totalIncome).toBe(200000);

      expect(trends[1].month).toBe('2025-02');
      expect(trends[1].totalExpenses).toBe(-10000);
      expect(trends[1].totalIncome).toBe(150000);
    });

    it('returns empty array when no transactions exist', () => {
      const trends = getTrendData(db, 6);
      expect(trends).toHaveLength(0);
    });
  });
});
