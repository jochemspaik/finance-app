import type { Db } from './db/index.ts';
import * as schema from './db/schema.ts';
import { eq, and } from 'drizzle-orm';

interface MonthlyCloseResult {
  plan: typeof schema.monthlyPlans.$inferSelect;
  snapshots: Array<typeof schema.goalSnapshots.$inferSelect>;
}

export function nextMonth(month: string): string {
  const [year, m] = month.split('-').map(Number);
  if (m === 12) return `${year + 1}-01`;
  return `${year}-${String(m + 1).padStart(2, '0')}`;
}

export function getMonthlyPlan(db: Db, month: string) {
  return db.select().from(schema.monthlyPlans)
    .where(eq(schema.monthlyPlans.month, month)).get() ?? null;
}

export function closeMonth(
  db: Db,
  month: string,
  goalStandings: Array<{ goalId: number; amountCents: number }>,
  nextMonthBudget?: number,
  notes?: string,
): MonthlyCloseResult {
  return db.transaction((tx) => {
    const now = new Date().toISOString();

    // 1. Create or update the plan for this month
    const existingPlan = tx.select().from(schema.monthlyPlans)
      .where(eq(schema.monthlyPlans.month, month)).get();

    let plan: typeof schema.monthlyPlans.$inferSelect;
    if (existingPlan) {
      tx.update(schema.monthlyPlans)
        .set({ closedAt: now, notes: notes ?? existingPlan.notes })
        .where(eq(schema.monthlyPlans.id, existingPlan.id))
        .run();
      plan = tx.select().from(schema.monthlyPlans)
        .where(eq(schema.monthlyPlans.id, existingPlan.id)).get()!;
    } else {
      plan = tx.insert(schema.monthlyPlans)
        .values({ month, closedAt: now, notes })
        .returning().get();
    }

    // 2. For each goal standing: upsert snapshot + update goal's current_cents
    const snapshots: Array<typeof schema.goalSnapshots.$inferSelect> = [];

    for (const standing of goalStandings) {
      // Upsert snapshot
      const existing = tx.select().from(schema.goalSnapshots)
        .where(and(
          eq(schema.goalSnapshots.goalId, standing.goalId),
          eq(schema.goalSnapshots.month, month),
        )).get();

      if (existing) {
        tx.update(schema.goalSnapshots)
          .set({ amountCents: standing.amountCents })
          .where(eq(schema.goalSnapshots.id, existing.id))
          .run();
      } else {
        tx.insert(schema.goalSnapshots)
          .values({ goalId: standing.goalId, month, amountCents: standing.amountCents })
          .run();
      }

      // Re-read the snapshot to return it
      const snap = tx.select().from(schema.goalSnapshots)
        .where(and(
          eq(schema.goalSnapshots.goalId, standing.goalId),
          eq(schema.goalSnapshots.month, month),
        )).get()!;
      snapshots.push(snap);

      // Update goal's current_cents
      tx.update(schema.goals)
        .set({ currentCents: standing.amountCents })
        .where(eq(schema.goals.id, standing.goalId))
        .run();
    }

    // 3. Optionally create/update a plan for the next month
    if (nextMonthBudget !== undefined) {
      const next = nextMonth(month);
      const existingNext = tx.select().from(schema.monthlyPlans)
        .where(eq(schema.monthlyPlans.month, next)).get();

      if (existingNext) {
        tx.update(schema.monthlyPlans)
          .set({ plannedVariableBudgetCents: nextMonthBudget })
          .where(eq(schema.monthlyPlans.id, existingNext.id))
          .run();
      } else {
        tx.insert(schema.monthlyPlans)
          .values({ month: next, plannedVariableBudgetCents: nextMonthBudget })
          .run();
      }
    }

    return { plan, snapshots };
  });
}
