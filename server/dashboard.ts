import { sql, and, eq, ne, isNull, or, desc, asc } from 'drizzle-orm';
import * as schema from './db/schema.ts';
import type { Db } from './db/index.ts';

interface CategoryBreakdownItem {
  categoryId: number | null;
  name: string;
  color: string;
  totalCents: number;
  count: number;
}

interface TopExpense {
  id: number;
  description: string;
  amountCents: number;
  date: string;
}

interface DashboardData {
  totalExpenses: number;
  totalIncome: number;
  net: number;
  categoryBreakdown: CategoryBreakdownItem[];
  topExpenses: TopExpense[];
  uncategorizedCount: number;
}

interface TrendMonth {
  month: string;
  totalExpenses: number;
  totalIncome: number;
}

export function getDashboardData(db: Db, month: string, account?: string): DashboardData {
  // Find the Transfer category ID to exclude
  const transferCat = db.select({ id: schema.categories.id })
    .from(schema.categories)
    .where(eq(schema.categories.name, 'Transfer'))
    .all();
  const transferId = transferCat.length > 0 ? transferCat[0].id : -1;

  // Get all transactions for this month, excluding Transfer
  const monthPrefix = `${month}%`;
  const conditions = [
    sql`${schema.transactions.date} LIKE ${monthPrefix}`,
    or(
      isNull(schema.transactions.categoryId),
      ne(schema.transactions.categoryId, transferId),
    ),
  ];
  if (account) {
    conditions.push(eq(schema.transactions.sourceAccount, account));
  }

  const rows = db.select({
    categoryId: schema.transactions.categoryId,
    amountCents: schema.transactions.amountCents,
  })
    .from(schema.transactions)
    .where(and(...conditions))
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
  const catMap = new Map(
    allCategories.map(c => [c.id, c] as const),
  );

  const categoryBreakdown: CategoryBreakdownItem[] = [];
  for (const [catId, group] of groupMap) {
    // Only include expenses in breakdown
    if (group.totalCents >= 0) continue;

    const cat = catId !== null ? catMap.get(catId) : null;
    categoryBreakdown.push({
      categoryId: catId,
      name: cat ? cat.name : 'Ongecategoriseerd',
      color: cat?.color || '#9ca3af',
      totalCents: group.totalCents,
      count: group.count,
    });
  }

  // Sort by absolute amount descending
  categoryBreakdown.sort((a, b) => Math.abs(b.totalCents) - Math.abs(a.totalCents));

  // Top 5 expenses (most negative first), excluding Transfer
  const topConditions = [
    sql`${schema.transactions.date} LIKE ${monthPrefix}`,
    sql`${schema.transactions.amountCents} < 0`,
    or(
      isNull(schema.transactions.categoryId),
      ne(schema.transactions.categoryId, transferId),
    ),
  ];
  if (account) {
    topConditions.push(eq(schema.transactions.sourceAccount, account));
  }

  const topExpenses = db.select({
    id: schema.transactions.id,
    description: schema.transactions.description,
    amountCents: schema.transactions.amountCents,
    date: schema.transactions.date,
  })
    .from(schema.transactions)
    .where(and(...topConditions))
    .orderBy(asc(schema.transactions.amountCents))
    .limit(5)
    .all();

  // Count uncategorized transactions in this month
  const uncatConditions = [
    sql`${schema.transactions.date} LIKE ${monthPrefix}`,
    isNull(schema.transactions.categoryId),
  ];
  if (account) {
    uncatConditions.push(eq(schema.transactions.sourceAccount, account));
  }

  const uncategorizedRows = db.select({
    count: sql<number>`count(*)`,
  })
    .from(schema.transactions)
    .where(and(...uncatConditions))
    .all();
  const uncategorizedCount = uncategorizedRows[0]?.count ?? 0;

  return {
    totalExpenses,
    totalIncome,
    net: totalExpenses + totalIncome,
    categoryBreakdown,
    topExpenses,
    uncategorizedCount,
  };
}

export function getAvailableMonths(db: Db, account?: string): string[] {
  const conditions = account
    ? [eq(schema.transactions.sourceAccount, account)]
    : [];

  const query = db.select({
    month: sql<string>`substr(${schema.transactions.date}, 1, 7)`,
  })
    .from(schema.transactions);

  const rows = (conditions.length > 0
    ? query.where(and(...conditions))
    : query
  )
    .groupBy(sql`substr(${schema.transactions.date}, 1, 7)`)
    .orderBy(desc(sql`substr(${schema.transactions.date}, 1, 7)`))
    .all();

  return rows.map(r => r.month);
}

export function getAvailableAccounts(db: Db): string[] {
  const rows = db.selectDistinct({
    account: schema.transactions.sourceAccount,
  })
    .from(schema.transactions)
    .orderBy(schema.transactions.sourceAccount)
    .all();

  return rows.map(r => r.account);
}

interface CockpitData {
  income: number;           // sum of positive transactions (cents)
  fixedExpenses: number;    // sum of negative transactions where category.is_fixed = 1 (negative number)
  variableExpenses: number; // sum of negative transactions where category.is_fixed = 0 or uncategorized (negative number)
  budget: number;           // income - |fixedExpenses|
  remaining: number;        // budget - |variableExpenses|
  uncategorizedCount: number;
}

export function getCockpitData(db: Db, month: string, account?: string): CockpitData {
  // Find the Transfer category ID to exclude
  const transferCat = db.select({ id: schema.categories.id })
    .from(schema.categories)
    .where(eq(schema.categories.name, 'Transfer'))
    .all();
  const transferId = transferCat.length > 0 ? transferCat[0].id : -1;

  // Get all transactions for this month, excluding Transfer
  const monthPrefix = `${month}%`;
  const conditions = [
    sql`${schema.transactions.date} LIKE ${monthPrefix}`,
    or(
      isNull(schema.transactions.categoryId),
      ne(schema.transactions.categoryId, transferId),
    ),
  ];
  if (account) {
    conditions.push(eq(schema.transactions.sourceAccount, account));
  }

  const rows = db.select({
    categoryId: schema.transactions.categoryId,
    amountCents: schema.transactions.amountCents,
  })
    .from(schema.transactions)
    .where(and(...conditions))
    .all();

  // Build a map of category id -> isFixed
  const allCategories = db.select({ id: schema.categories.id, isFixed: schema.categories.isFixed })
    .from(schema.categories)
    .all();
  const fixedMap = new Map(allCategories.map(c => [c.id, c.isFixed] as const));

  let income = 0;
  let fixedExpenses = 0;
  let variableExpenses = 0;
  let uncategorizedCount = 0;

  for (const row of rows) {
    if (row.amountCents >= 0) {
      income += row.amountCents;
    } else {
      // Negative transaction: check if fixed or variable
      const isFixed = row.categoryId !== null ? fixedMap.get(row.categoryId) : undefined;
      if (isFixed === 1) {
        fixedExpenses += row.amountCents;
      } else {
        variableExpenses += row.amountCents;
      }
    }

    if (row.categoryId === null && row.amountCents < 0) {
      uncategorizedCount++;
    }
  }

  const budget = income - Math.abs(fixedExpenses);
  const remaining = budget - Math.abs(variableExpenses);

  return {
    income,
    fixedExpenses,
    variableExpenses,
    budget,
    remaining,
    uncategorizedCount,
  };
}

export function getTrendData(db: Db, monthCount: number, account?: string): TrendMonth[] {
  const months = getAvailableMonths(db, account).slice(0, monthCount).reverse();
  return months.map(month => {
    const data = getDashboardData(db, month, account);
    return {
      month,
      totalExpenses: data.totalExpenses,
      totalIncome: data.totalIncome,
    };
  });
}
