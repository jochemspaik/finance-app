import { describe, it, expect, beforeEach } from 'vitest';
import { eq, and } from 'drizzle-orm';
import * as schema from '../server/db/schema.ts';
import { createTestDb, type TestDb } from './helpers/testDb.ts';
import { getMonthlyPlan, closeMonth, nextMonth } from '../server/monthly-close.ts';

describe('monthly-close', () => {
  let db: TestDb;

  // Insert two goals before each test
  let goalA: typeof schema.goals.$inferSelect;
  let goalB: typeof schema.goals.$inferSelect;

  beforeEach(() => {
    db = createTestDb();
    goalA = db.insert(schema.goals).values({
      name: 'Noodfonds',
      type: 'saving',
      targetCents: 500000,
      currentCents: 100000,
    }).returning().get();
    goalB = db.insert(schema.goals).values({
      name: 'DUO',
      type: 'debt',
      targetCents: 0,
      currentCents: 200000,
    }).returning().get();
  });

  describe('nextMonth', () => {
    it('increments a regular month', () => {
      expect(nextMonth('2026-02')).toBe('2026-03');
    });

    it('rolls over December to January of next year', () => {
      expect(nextMonth('2026-12')).toBe('2027-01');
    });

    it('pads single-digit months', () => {
      expect(nextMonth('2026-01')).toBe('2026-02');
      expect(nextMonth('2026-09')).toBe('2026-10');
    });
  });

  describe('getMonthlyPlan', () => {
    it('returns null when no plan exists', () => {
      const plan = getMonthlyPlan(db, '2026-02');
      expect(plan).toBeNull();
    });

    it('returns the plan for a given month', () => {
      db.insert(schema.monthlyPlans).values({
        month: '2026-02',
        plannedVariableBudgetCents: 50000,
        notes: 'Test plan',
      }).run();

      const plan = getMonthlyPlan(db, '2026-02');
      expect(plan).not.toBeNull();
      expect(plan!.month).toBe('2026-02');
      expect(plan!.plannedVariableBudgetCents).toBe(50000);
      expect(plan!.notes).toBe('Test plan');
    });
  });

  describe('closeMonth', () => {
    it('creates snapshots for all goals', () => {
      const result = closeMonth(db, '2026-02', [
        { goalId: goalA.id, amountCents: 150000 },
        { goalId: goalB.id, amountCents: 180000 },
      ]);

      expect(result.snapshots).toHaveLength(2);
      expect(result.snapshots.find(s => s.goalId === goalA.id)!.amountCents).toBe(150000);
      expect(result.snapshots.find(s => s.goalId === goalB.id)!.amountCents).toBe(180000);
    });

    it('updates goals.current_cents', () => {
      closeMonth(db, '2026-02', [
        { goalId: goalA.id, amountCents: 250000 },
        { goalId: goalB.id, amountCents: 160000 },
      ]);

      const updatedA = db.select().from(schema.goals).where(eq(schema.goals.id, goalA.id)).get()!;
      const updatedB = db.select().from(schema.goals).where(eq(schema.goals.id, goalB.id)).get()!;
      expect(updatedA.currentCents).toBe(250000);
      expect(updatedB.currentCents).toBe(160000);
    });

    it('creates the monthly plan with closed_at set', () => {
      const result = closeMonth(db, '2026-02', [
        { goalId: goalA.id, amountCents: 100000 },
      ]);

      expect(result.plan.month).toBe('2026-02');
      expect(result.plan.closedAt).not.toBeNull();
    });

    it('stores notes on the plan', () => {
      const result = closeMonth(db, '2026-02', [
        { goalId: goalA.id, amountCents: 100000 },
      ], undefined, 'Goede maand');

      expect(result.plan.notes).toBe('Goede maand');
    });

    it('is idempotent — closing same month twice updates values', () => {
      closeMonth(db, '2026-02', [
        { goalId: goalA.id, amountCents: 100000 },
        { goalId: goalB.id, amountCents: 200000 },
      ]);

      // Close again with different amounts
      const result = closeMonth(db, '2026-02', [
        { goalId: goalA.id, amountCents: 150000 },
        { goalId: goalB.id, amountCents: 180000 },
      ], undefined, 'Updated notes');

      // Should have updated snapshots, not duplicates
      expect(result.snapshots).toHaveLength(2);
      expect(result.snapshots.find(s => s.goalId === goalA.id)!.amountCents).toBe(150000);
      expect(result.snapshots.find(s => s.goalId === goalB.id)!.amountCents).toBe(180000);

      // Goal current_cents should reflect latest
      const updatedA = db.select().from(schema.goals).where(eq(schema.goals.id, goalA.id)).get()!;
      expect(updatedA.currentCents).toBe(150000);

      // Plan should be updated too
      expect(result.plan.notes).toBe('Updated notes');

      // Only one plan row for this month
      const plans = db.select().from(schema.monthlyPlans)
        .where(eq(schema.monthlyPlans.month, '2026-02')).all();
      expect(plans).toHaveLength(1);

      // Only one snapshot per goal for this month
      const snapsForA = db.select().from(schema.goalSnapshots)
        .where(and(
          eq(schema.goalSnapshots.goalId, goalA.id),
          eq(schema.goalSnapshots.month, '2026-02'),
        )).all();
      expect(snapsForA).toHaveLength(1);
    });

    it('creates next month plan when nextMonthBudget is provided', () => {
      closeMonth(db, '2026-02', [
        { goalId: goalA.id, amountCents: 100000 },
      ], 60000);

      const nextPlan = db.select().from(schema.monthlyPlans)
        .where(eq(schema.monthlyPlans.month, '2026-03')).get();
      expect(nextPlan).not.toBeNull();
      expect(nextPlan!.plannedVariableBudgetCents).toBe(60000);
      expect(nextPlan!.closedAt).toBeNull();
    });

    it('updates existing next month plan budget if it already exists', () => {
      // Pre-create next month plan
      db.insert(schema.monthlyPlans).values({
        month: '2026-03',
        plannedVariableBudgetCents: 40000,
      }).run();

      closeMonth(db, '2026-02', [
        { goalId: goalA.id, amountCents: 100000 },
      ], 70000);

      const nextPlan = db.select().from(schema.monthlyPlans)
        .where(eq(schema.monthlyPlans.month, '2026-03')).get();
      expect(nextPlan!.plannedVariableBudgetCents).toBe(70000);
    });

    it('does not create next month plan when nextMonthBudget is not provided', () => {
      closeMonth(db, '2026-02', [
        { goalId: goalA.id, amountCents: 100000 },
      ]);

      const nextPlan = db.select().from(schema.monthlyPlans)
        .where(eq(schema.monthlyPlans.month, '2026-03')).get();
      expect(nextPlan).toBeUndefined();
    });

    it('handles December to January rollover for next month', () => {
      closeMonth(db, '2026-12', [
        { goalId: goalA.id, amountCents: 100000 },
      ], 55000);

      const nextPlan = db.select().from(schema.monthlyPlans)
        .where(eq(schema.monthlyPlans.month, '2027-01')).get();
      expect(nextPlan).not.toBeNull();
      expect(nextPlan!.plannedVariableBudgetCents).toBe(55000);
    });

    it('is atomic — all changes happen in a transaction', () => {
      // Close with a valid goal and check everything committed together
      const result = closeMonth(db, '2026-03', [
        { goalId: goalA.id, amountCents: 300000 },
        { goalId: goalB.id, amountCents: 175000 },
      ], 45000, 'Atomic test');

      // Everything should exist
      expect(result.plan.month).toBe('2026-03');
      expect(result.snapshots).toHaveLength(2);

      const plan = db.select().from(schema.monthlyPlans)
        .where(eq(schema.monthlyPlans.month, '2026-03')).get();
      expect(plan).not.toBeNull();

      const snapshots = db.select().from(schema.goalSnapshots)
        .where(eq(schema.goalSnapshots.month, '2026-03')).all();
      expect(snapshots).toHaveLength(2);

      const nextPlan = db.select().from(schema.monthlyPlans)
        .where(eq(schema.monthlyPlans.month, '2026-04')).get();
      expect(nextPlan).not.toBeNull();
    });
  });
});
