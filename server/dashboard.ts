import { sql, and, eq, ne, isNull, or, desc } from 'drizzle-orm';
import * as schema from './db/schema.ts';

interface CategoryBreakdownItem {
  categoryId: number | null;
  name: string;
  color: string;
  totalCents: number;
  count: number;
}

interface DashboardData {
  totalExpenses: number;
  totalIncome: number;
  net: number;
  categoryBreakdown: CategoryBreakdownItem[];
}

export function getDashboardData(db: any, month: string): DashboardData {
  // Find the Transfer category ID to exclude
  const transferCat = db.select({ id: schema.categories.id })
    .from(schema.categories)
    .where(eq(schema.categories.name, 'Transfer'))
    .all();
  const transferId = transferCat.length > 0 ? transferCat[0].id : -1;

  // Get all transactions for this month, excluding Transfer
  const monthPrefix = `${month}%`;
  const rows = db.select({
    categoryId: schema.transactions.categoryId,
    amountCents: schema.transactions.amountCents,
  })
    .from(schema.transactions)
    .where(
      and(
        sql`${schema.transactions.date} LIKE ${monthPrefix}`,
        or(
          isNull(schema.transactions.categoryId),
          ne(schema.transactions.categoryId, transferId),
        ),
      ),
    )
    .all();

  let totalExpenses = 0;
  let totalIncome = 0;

  // Group by categoryId
  const groupMap = new Map<number | null, { totalCents: number; count: number }>();

  for (const row of rows) {
    if (row.amountCents < 0) {
      totalExpenses += row.amountCents;
    } else {
      totalIncome += row.amountCents;
    }

    const key = row.categoryId;
    const existing = groupMap.get(key);
    if (existing) {
      existing.totalCents += row.amountCents;
      existing.count++;
    } else {
      groupMap.set(key, { totalCents: row.amountCents, count: 1 });
    }
  }

  // Look up category names and colors
  const allCategories = db.select().from(schema.categories).all();
  const catMap = new Map<number, { id: number; name: string; color: string | null }>(
    allCategories.map((c: any) => [c.id, c]),
  );

  const categoryBreakdown: CategoryBreakdownItem[] = [];
  for (const [catId, group] of groupMap) {
    // Only include expenses in breakdown
    if (group.totalCents >= 0) continue;

    const cat = catId !== null ? catMap.get(catId) : null;
    categoryBreakdown.push({
      categoryId: catId,
      name: cat ? cat.name : 'Uncategorized',
      color: cat?.color || '#9ca3af',
      totalCents: group.totalCents,
      count: group.count,
    });
  }

  // Sort by absolute amount descending
  categoryBreakdown.sort((a, b) => Math.abs(b.totalCents) - Math.abs(a.totalCents));

  return {
    totalExpenses,
    totalIncome,
    net: totalExpenses + totalIncome,
    categoryBreakdown,
  };
}

export function getAvailableMonths(db: any): string[] {
  const rows = db.select({
    month: sql<string>`substr(${schema.transactions.date}, 1, 7)`,
  })
    .from(schema.transactions)
    .groupBy(sql`substr(${schema.transactions.date}, 1, 7)`)
    .orderBy(desc(sql`substr(${schema.transactions.date}, 1, 7)`))
    .all();

  return rows.map((r: any) => r.month);
}
