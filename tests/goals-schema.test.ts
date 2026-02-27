import { describe, it, expect, beforeAll } from 'vitest';
import { eq } from 'drizzle-orm';
import * as schema from '../server/db/schema.ts';
import { createTestDb, type TestDb } from './helpers/testDb.ts';

describe('V3 schema extensions', () => {
  let db: TestDb;

  beforeAll(() => {
    db = createTestDb();
  });

  describe('categories.is_fixed', () => {
    it('defaults to 0 (variable)', () => {
      const cat = db.insert(schema.categories)
        .values({ name: 'Boodschappen', color: '#4ade80' })
        .returning().get();
      expect(cat.isFixed).toBe(0);
    });

    it('can be set to 1 (fixed)', () => {
      const cat = db.insert(schema.categories)
        .values({ name: 'Hypotheek', color: '#a78bfa', isFixed: 1 })
        .returning().get();
      expect(cat.isFixed).toBe(1);
    });
  });

  describe('goals table', () => {
    it('creates a goal with required fields', () => {
      const goal = db.insert(schema.goals).values({
        name: 'Noodfonds',
        type: 'saving',
        targetCents: 2850000,
        currentCents: 0,
        monthlyTargetCents: 50000,
      }).returning().get();

      expect(goal.id).toBeDefined();
      expect(goal.name).toBe('Noodfonds');
      expect(goal.type).toBe('saving');
      expect(goal.targetCents).toBe(2850000);
      expect(goal.currentCents).toBe(0);
      expect(goal.monthlyTargetCents).toBe(50000);
    });

    it('allows nullable fields for different goal types', () => {
      const investment = db.insert(schema.goals).values({
        name: 'Crypto',
        type: 'investment',
        currentCents: 128400,
      }).returning().get();

      expect(investment.targetCents).toBeNull();
      expect(investment.monthlyTargetCents).toBeNull();
      expect(investment.monthlyPaymentCents).toBeNull();
      expect(investment.interestRate).toBeNull();
    });

    it('stores debt-specific fields', () => {
      const debt = db.insert(schema.goals).values({
        name: 'DUO',
        type: 'debt',
        targetCents: 0,
        currentCents: 4336000,
        monthlyPaymentCents: 40400,
        interestRate: 2.95,
      }).returning().get();

      expect(debt.monthlyPaymentCents).toBe(40400);
      expect(debt.interestRate).toBe(2.95);
    });
  });

  describe('goal_snapshots table', () => {
    it('creates a snapshot linked to a goal', () => {
      const goal = db.insert(schema.goals).values({
        name: 'Buffer',
        type: 'buffer',
        targetCents: 100000,
        currentCents: 28000,
      }).returning().get();

      const snap = db.insert(schema.goalSnapshots).values({
        goalId: goal.id,
        month: '2026-02',
        amountCents: 28000,
      }).returning().get();

      expect(snap.goalId).toBe(goal.id);
      expect(snap.month).toBe('2026-02');
      expect(snap.amountCents).toBe(28000);
    });

    it('enforces UNIQUE(goal_id, month)', () => {
      const goal = db.insert(schema.goals).values({
        name: 'Unique test',
        type: 'saving',
        currentCents: 0,
      }).returning().get();

      db.insert(schema.goalSnapshots).values({
        goalId: goal.id,
        month: '2026-01',
        amountCents: 1000,
      }).run();

      expect(() => {
        db.insert(schema.goalSnapshots).values({
          goalId: goal.id,
          month: '2026-01',
          amountCents: 2000,
        }).run();
      }).toThrow();
    });

    it('cascades on goal delete', () => {
      const goal = db.insert(schema.goals).values({
        name: 'Cascade test',
        type: 'buffer',
        currentCents: 0,
      }).returning().get();

      db.insert(schema.goalSnapshots).values({
        goalId: goal.id,
        month: '2026-01',
        amountCents: 5000,
      }).run();

      // Delete the goal
      db.delete(schema.goals).where(eq(schema.goals.id, goal.id)).run();

      // Snapshot should be gone
      const remaining = db.select().from(schema.goalSnapshots)
        .where(eq(schema.goalSnapshots.goalId, goal.id)).all();
      expect(remaining).toHaveLength(0);
    });
  });

  describe('monthly_plans table', () => {
    it('creates a monthly plan', () => {
      const plan = db.insert(schema.monthlyPlans).values({
        month: '2026-03',
        plannedVariableBudgetCents: 52600,
      }).returning().get();

      expect(plan.month).toBe('2026-03');
      expect(plan.plannedVariableBudgetCents).toBe(52600);
      expect(plan.closedAt).toBeNull();
    });

    it('enforces unique month', () => {
      db.insert(schema.monthlyPlans).values({
        month: '2026-04',
        plannedVariableBudgetCents: 50000,
      }).run();

      expect(() => {
        db.insert(schema.monthlyPlans).values({
          month: '2026-04',
          plannedVariableBudgetCents: 60000,
        }).run();
      }).toThrow();
    });
  });
});
