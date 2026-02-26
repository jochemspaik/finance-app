import { describe, it, expect, beforeEach } from 'vitest';
import { createTestDb, type TestDb } from './helpers/testDb.ts';
import { getAllGoals, createGoal, updateGoal, deleteGoal, createSnapshot, getSnapshots } from '../server/goals.ts';
import * as schema from '../server/db/schema.ts';

describe('goals CRUD', () => {
  let db: TestDb;

  beforeEach(() => {
    db = createTestDb();
  });

  function insertGoal(overrides: Partial<typeof schema.goals.$inferInsert> = {}) {
    return db.insert(schema.goals).values({
      name: 'Noodfonds',
      type: 'buffer',
      targetCents: 500000,
      currentCents: 100000,
      priority: 0,
      ...overrides,
    }).returning().all()[0];
  }

  describe('getAllGoals', () => {
    it('returns empty array when no goals', () => {
      const result = getAllGoals(db);
      expect(result).toEqual([]);
    });

    it('returns goals sorted by priority ASC', () => {
      insertGoal({ name: 'Low priority', priority: 10 });
      insertGoal({ name: 'High priority', priority: 1 });
      insertGoal({ name: 'Medium priority', priority: 5 });

      const result = getAllGoals(db);
      expect(result).toHaveLength(3);
      expect(result[0].name).toBe('High priority');
      expect(result[1].name).toBe('Medium priority');
      expect(result[2].name).toBe('Low priority');
    });
  });

  describe('createGoal', () => {
    it('creates and returns a goal', () => {
      const result = createGoal(db, {
        name: 'Noodfonds',
        type: 'buffer',
        targetCents: 500000,
        currentCents: 100000,
        priority: 1,
        icon: '🏦',
      });

      expect(result.id).toBeDefined();
      expect(result.name).toBe('Noodfonds');
      expect(result.type).toBe('buffer');
      expect(result.targetCents).toBe(500000);
      expect(result.currentCents).toBe(100000);
      expect(result.priority).toBe(1);
      expect(result.icon).toBe('🏦');
    });

    it('creates with minimal fields (investment type)', () => {
      const result = createGoal(db, {
        name: 'VWRL ETF',
        type: 'investment',
        currentCents: 250000,
      });

      expect(result.id).toBeDefined();
      expect(result.name).toBe('VWRL ETF');
      expect(result.type).toBe('investment');
      expect(result.currentCents).toBe(250000);
      expect(result.targetCents).toBeNull();
      expect(result.monthlyTargetCents).toBeNull();
      expect(result.priority).toBe(0); // default
    });
  });

  describe('updateGoal', () => {
    it('updates specific fields', () => {
      const goal = insertGoal({ name: 'Noodfonds', currentCents: 100000 });

      const updated = updateGoal(db, goal.id, { currentCents: 200000, name: 'Buffer' });

      expect(updated).not.toBeNull();
      expect(updated!.currentCents).toBe(200000);
      expect(updated!.name).toBe('Buffer');
      expect(updated!.type).toBe('buffer'); // unchanged
    });

    it('returns null for non-existent id', () => {
      const result = updateGoal(db, 99999, { name: 'Ghost' });
      expect(result).toBeNull();
    });
  });

  describe('deleteGoal', () => {
    it('removes goal and cascading snapshots', () => {
      const goal = insertGoal();

      // Add a snapshot
      db.insert(schema.goalSnapshots).values({
        goalId: goal.id,
        month: '2025-01',
        amountCents: 100000,
      }).run();

      const result = deleteGoal(db, goal.id);
      expect(result).toEqual({ deleted: true });

      // Verify goal is gone
      const goals = db.select().from(schema.goals).all();
      expect(goals).toHaveLength(0);

      // Verify snapshot is also gone (cascade)
      const snapshots = db.select().from(schema.goalSnapshots).all();
      expect(snapshots).toHaveLength(0);
    });

    it('returns deleted: false for non-existent id', () => {
      const result = deleteGoal(db, 99999);
      expect(result).toEqual({ deleted: false });
    });
  });

  describe('createSnapshot', () => {
    it('creates a snapshot', () => {
      const goal = insertGoal();

      const snap = createSnapshot(db, goal.id, '2025-01', 150000);

      expect(snap.id).toBeDefined();
      expect(snap.goalId).toBe(goal.id);
      expect(snap.month).toBe('2025-01');
      expect(snap.amountCents).toBe(150000);
    });

    it('throws on duplicate (goal_id + month)', () => {
      const goal = insertGoal();
      createSnapshot(db, goal.id, '2025-01', 150000);

      expect(() => {
        createSnapshot(db, goal.id, '2025-01', 200000);
      }).toThrow();
    });
  });

  describe('getSnapshots', () => {
    it('returns snapshots sorted by month DESC', () => {
      const goal = insertGoal();
      createSnapshot(db, goal.id, '2025-01', 100000);
      createSnapshot(db, goal.id, '2025-03', 300000);
      createSnapshot(db, goal.id, '2025-02', 200000);

      const result = getSnapshots(db, goal.id);
      expect(result).toHaveLength(3);
      expect(result[0].month).toBe('2025-03');
      expect(result[1].month).toBe('2025-02');
      expect(result[2].month).toBe('2025-01');
    });

    it('returns empty array for no snapshots', () => {
      const goal = insertGoal();
      const result = getSnapshots(db, goal.id);
      expect(result).toEqual([]);
    });
  });
});
