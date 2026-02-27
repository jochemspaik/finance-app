import type { Db } from './db/index.ts';
import * as schema from './db/schema.ts';
import { eq, asc, desc } from 'drizzle-orm';

export function getAllGoals(db: Db) {
  return db.select()
    .from(schema.goals)
    .orderBy(asc(schema.goals.priority))
    .all();
}

export function createGoal(db: Db, data: typeof schema.goals.$inferInsert) {
  return db.insert(schema.goals)
    .values(data)
    .returning()
    .get();
}

export function updateGoal(db: Db, id: number, data: Partial<typeof schema.goals.$inferInsert>) {
  const result = db.update(schema.goals)
    .set(data)
    .where(eq(schema.goals.id, id))
    .returning()
    .all();

  return result.length > 0 ? result[0] : null;
}

export function deleteGoal(db: Db, id: number): { deleted: boolean } {
  const result = db.delete(schema.goals)
    .where(eq(schema.goals.id, id))
    .returning()
    .all();

  return { deleted: result.length > 0 };
}

export function createSnapshot(db: Db, goalId: number, month: string, amountCents: number) {
  return db.insert(schema.goalSnapshots)
    .values({ goalId, month, amountCents })
    .returning()
    .get();
}

export function getSnapshots(db: Db, goalId: number) {
  return db.select()
    .from(schema.goalSnapshots)
    .where(eq(schema.goalSnapshots.goalId, goalId))
    .orderBy(desc(schema.goalSnapshots.month))
    .all();
}
