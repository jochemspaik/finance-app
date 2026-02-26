import { describe, it, expect, beforeEach } from 'vitest';
import { createTestDb, type TestDb } from './helpers/testDb.ts';
import { getCockpitData } from '../server/dashboard.ts';
import * as schema from '../server/db/schema.ts';

describe('getCockpitData', () => {
  let db: TestDb;
  let wonenId: number;
  let groceryId: number;
  let transferId: number;

  beforeEach(() => {
    db = createTestDb();

    // Seed categories: Wonen is fixed, Boodschappen is variable (default)
    wonenId = db.insert(schema.categories).values({ name: 'Wonen', color: '#a78bfa', isFixed: 1 }).returning().all()[0].id;
    groceryId = db.insert(schema.categories).values({ name: 'Boodschappen', color: '#4ade80' }).returning().all()[0].id;
    transferId = db.insert(schema.categories).values({ name: 'Transfer', color: '#d1d5db' }).returning().all()[0].id;
  });

  function insertTx(date: string, amountCents: number, categoryId: number | null = null, account = 'bunq-prive') {
    return db.insert(schema.transactions).values({
      date,
      description: 'Test',
      amountCents,
      sourceAccount: account,
      dedupHash: `hash-${Math.random()}`,
      categoryId,
    }).returning().all()[0];
  }

  it('returns zeros for empty month', () => {
    const data = getCockpitData(db, '2025-06');
    expect(data.income).toBe(0);
    expect(data.fixedExpenses).toBe(0);
    expect(data.variableExpenses).toBe(0);
    expect(data.budget).toBe(0);
    expect(data.remaining).toBe(0);
    expect(data.uncategorizedCount).toBe(0);
  });

  it('correctly splits income from expenses', () => {
    insertTx('2025-01-01', 200000, null); // income
    insertTx('2025-01-15', -5000, groceryId); // variable expense

    const data = getCockpitData(db, '2025-01');
    expect(data.income).toBe(200000);
    expect(data.variableExpenses).toBe(-5000);
  });

  it('fixed expenses: transactions with is_fixed=1 category go to fixedExpenses', () => {
    insertTx('2025-01-01', 200000, null); // income
    insertTx('2025-01-05', -100000, wonenId); // fixed: rent

    const data = getCockpitData(db, '2025-01');
    expect(data.fixedExpenses).toBe(-100000);
    expect(data.variableExpenses).toBe(0);
  });

  it('variable expenses: transactions with is_fixed=0 category go to variableExpenses', () => {
    insertTx('2025-01-15', -5000, groceryId);
    insertTx('2025-01-20', -3000, groceryId);

    const data = getCockpitData(db, '2025-01');
    expect(data.variableExpenses).toBe(-8000);
    expect(data.fixedExpenses).toBe(0);
  });

  it('uncategorized transactions count as variable expenses', () => {
    insertTx('2025-01-15', -7000, null); // no category

    const data = getCockpitData(db, '2025-01');
    expect(data.variableExpenses).toBe(-7000);
    expect(data.fixedExpenses).toBe(0);
  });

  it('Transfer category is excluded from all calculations', () => {
    insertTx('2025-01-01', 200000, null); // income
    insertTx('2025-01-10', -100000, transferId); // transfer - excluded
    insertTx('2025-01-15', -5000, groceryId);

    const data = getCockpitData(db, '2025-01');
    expect(data.income).toBe(200000);
    expect(data.variableExpenses).toBe(-5000);
    expect(data.fixedExpenses).toBe(0);
    // Transfer should NOT appear in any total
    expect(data.budget).toBe(200000);
  });

  it('budget calculation: income - |fixedExpenses|', () => {
    insertTx('2025-01-01', 300000, null); // income: 3000
    insertTx('2025-01-05', -100000, wonenId); // fixed: -1000

    const data = getCockpitData(db, '2025-01');
    expect(data.budget).toBe(200000); // 300000 - 100000
  });

  it('remaining calculation: budget - |variableExpenses|', () => {
    insertTx('2025-01-01', 300000, null); // income: 3000
    insertTx('2025-01-05', -100000, wonenId); // fixed: -1000
    insertTx('2025-01-15', -50000, groceryId); // variable: -500

    const data = getCockpitData(db, '2025-01');
    expect(data.budget).toBe(200000); // 300000 - 100000
    expect(data.remaining).toBe(150000); // 200000 - 50000
  });

  it('account filter works', () => {
    insertTx('2025-01-01', 200000, null, 'bunq-prive');
    insertTx('2025-01-15', -5000, groceryId, 'bunq-prive');
    insertTx('2025-01-01', 100000, null, 'revolut-holdings');
    insertTx('2025-01-15', -3000, groceryId, 'revolut-holdings');

    const bunq = getCockpitData(db, '2025-01', 'bunq-prive');
    expect(bunq.income).toBe(200000);
    expect(bunq.variableExpenses).toBe(-5000);

    const revolut = getCockpitData(db, '2025-01', 'revolut-holdings');
    expect(revolut.income).toBe(100000);
    expect(revolut.variableExpenses).toBe(-3000);
  });

  it('uncategorizedCount is correct', () => {
    insertTx('2025-01-01', -5000, null); // uncategorized
    insertTx('2025-01-02', -3000, null); // uncategorized
    insertTx('2025-01-03', -2000, groceryId); // categorized
    insertTx('2025-01-04', -1000, wonenId); // categorized
    insertTx('2025-02-01', -4000, null); // different month

    const jan = getCockpitData(db, '2025-01');
    expect(jan.uncategorizedCount).toBe(2);

    const feb = getCockpitData(db, '2025-02');
    expect(feb.uncategorizedCount).toBe(1);
  });

  it('combines fixed and variable in a realistic scenario', () => {
    // Salary
    insertTx('2025-01-01', 350000, null);
    // Fixed costs
    insertTx('2025-01-02', -120000, wonenId); // rent
    // Variable costs
    insertTx('2025-01-10', -15000, groceryId);
    insertTx('2025-01-15', -8000, null); // uncategorized = variable

    const data = getCockpitData(db, '2025-01');
    expect(data.income).toBe(350000);
    expect(data.fixedExpenses).toBe(-120000);
    expect(data.variableExpenses).toBe(-23000); // -15000 + -8000
    expect(data.budget).toBe(230000); // 350000 - 120000
    expect(data.remaining).toBe(207000); // 230000 - 23000
    expect(data.uncategorizedCount).toBe(1); // just the -8000 one
  });
});
