import express from 'express';
import path from 'path';
import { db } from './db/index.ts';
import { seedCategories, seedGoals, backfillFixedCategories } from './db/seed.ts';
import { eq, desc, sql } from 'drizzle-orm';
import { categories, transactions, imports } from './db/schema.ts';
import { importTransactions } from './import.ts';
import { createRuleFromCorrection, findSimilarUncategorized } from './categorize.ts';
import { getDashboardData, getAvailableMonths, getAvailableAccounts, getTrendData, getCockpitData } from './dashboard.ts';
import { aiCategorizeUncategorized, applyAiDecisions, validateDecisions, aiAvailable } from './ai-categorize.ts';
import { getAllGoals, createGoal, updateGoal, deleteGoal } from './goals.ts';
import { getMonthlyPlan, closeMonth } from './monthly-close.ts';
import { fetchRecentBunqTransactions, bunqConfigured, BunqApiError } from './bunq-client.ts';
import { syncLogs } from './db/schema.ts';


const app = express();
app.use(express.json({ limit: '10mb' }));

// Seed data on startup
seedCategories();
seedGoals();
backfillFixedCategories();

// Health check
app.get('/api/health', (_req, res) => {
  const cats = db.select().from(categories).all();
  res.json({ status: 'ok', categories: cats.length });
});

// Import transactions
app.post('/api/import', (req, res) => {
  const { transactions: txs, filename, sourceFormat, sourceAccount } = req.body ?? {};

  if (!txs || !Array.isArray(txs) || txs.length === 0) {
    res.status(400).json({ error: 'No transactions provided' });
    return;
  }

  if (typeof filename !== 'string' || !filename) {
    res.status(400).json({ error: 'filename is required' });
    return;
  }

  if (sourceFormat !== 'bunq') {
    res.status(400).json({ error: 'sourceFormat must be: bunq' });
    return;
  }

  if (typeof sourceAccount !== 'string' || !sourceAccount.trim()) {
    res.status(400).json({ error: 'sourceAccount is required' });
    return;
  }

  try {
    const result = importTransactions(db, txs, filename, sourceFormat, sourceAccount);
    res.json(result);
  } catch (err) {
    console.error('Import failed:', err);
    res.status(500).json({ error: 'Import mislukt op de server' });
  }
});

// Import history
app.get('/api/imports', (_req, res) => {
  const rows = db.select().from(imports).orderBy(desc(imports.importedAt)).all();
  res.json(rows);
});

// Get all transactions (newest first)
app.get('/api/transactions', (_req, res) => {
  const rows = db.select({
    id: transactions.id,
    date: transactions.date,
    description: transactions.description,
    amountCents: transactions.amountCents,
    currency: transactions.currency,
    sourceAccount: transactions.sourceAccount,
    categoryId: transactions.categoryId,
  }).from(transactions).orderBy(desc(transactions.date)).all();
  res.json(rows);
});

// Get all categories
app.get('/api/categories', (_req, res) => {
  const rows = db.select().from(categories).all();
  res.json(rows);
});

// Create a new category
app.post('/api/categories', (req, res) => {
  const { name, color } = req.body ?? {};

  if (typeof name !== 'string' || !name.trim()) {
    res.status(400).json({ error: 'name is required' });
    return;
  }

  // Check for duplicate
  const existing = db.select().from(categories).where(eq(categories.name, name.trim())).all();
  if (existing.length > 0) {
    res.status(409).json({ error: 'Category already exists', category: existing[0] });
    return;
  }

  // Generate a random pleasant color if none provided
  const defaultColors = ['#f472b6', '#fb923c', '#a78bfa', '#34d399', '#60a5fa', '#fbbf24', '#e879f9', '#2dd4bf'];
  const fallbackColor = defaultColors[Math.floor(Math.random() * defaultColors.length)];

  const result = db.insert(categories).values({
    name: name.trim(),
    color: typeof color === 'string' ? color : fallbackColor,
  }).returning().get();

  res.status(201).json(result);
});

// Update transaction category + create rule
app.patch('/api/transactions/:id/category', (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (isNaN(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid transaction ID' });
    return;
  }

  const { categoryId, rulePattern, description } = req.body ?? {};

  if (typeof categoryId !== 'number' || categoryId <= 0) {
    res.status(400).json({ error: 'categoryId must be a positive number' });
    return;
  }

  // Update the transaction
  db.update(transactions)
    .set({ categoryId })
    .where(eq(transactions.id, id))
    .run();

  // Create rule from the correction pattern
  if (typeof rulePattern === 'string' && rulePattern.trim()) {
    createRuleFromCorrection(db, rulePattern, categoryId);
  }

  // Find similar uncategorized transactions
  const similar = typeof description === 'string' && description.trim()
    ? findSimilarUncategorized(db, description, id)
    : [];

  res.json({ ok: true, similar });
});

// Bulk categorize transactions
app.post('/api/transactions/bulk-categorize', (req, res) => {
  const { transactionIds, categoryId } = req.body ?? {};

  if (!Array.isArray(transactionIds) || transactionIds.length === 0 || !transactionIds.every((id: unknown) => typeof id === 'number' && id > 0)) {
    res.status(400).json({ error: 'transactionIds must be a non-empty array of positive numbers' });
    return;
  }

  if (typeof categoryId !== 'number' || categoryId <= 0) {
    res.status(400).json({ error: 'categoryId must be a positive number' });
    return;
  }

  // Verify category exists
  const cat = db.select().from(categories).where(eq(categories.id, categoryId)).all();
  if (cat.length === 0) {
    res.status(404).json({ error: 'Category not found' });
    return;
  }

  let updated = 0;
  for (const txId of transactionIds) {
    const result = db.update(transactions)
      .set({ categoryId })
      .where(
        sql`${transactions.id} = ${txId} AND ${transactions.categoryId} IS NULL`,
      )
      .run();
    updated += result.changes;
  }

  res.json({ updated });
});

// AI categorization
app.post('/api/categorize/ai', async (_req, res) => {
  if (!aiAvailable) {
    res.status(503).json({ error: 'Anthropic API key not configured' });
    return;
  }

  try {
    const suggestions = await aiCategorizeUncategorized(db);
    res.json({ suggestions });
  } catch (err) {
    console.error('AI categorization failed:', err);
    res.status(500).json({ error: 'AI categorization failed' });
  }
});

// Apply reviewed AI decisions
app.post('/api/categorize/apply', (req, res) => {
  const { decisions } = req.body ?? {};

  if (!Array.isArray(decisions) || !validateDecisions(decisions)) {
    res.status(400).json({ error: 'Invalid decisions: each must have numeric transactionId, categoryId, and string description' });
    return;
  }

  const applied = applyAiDecisions(db, decisions);
  res.json({ applied });
});

// Accounts
app.get('/api/accounts', (_req, res) => {
  const accounts = getAvailableAccounts(db);
  res.json(accounts);
});

app.delete('/api/accounts/:account', (req, res) => {
  const account = req.params.account;

  if (!account || !account.trim()) {
    res.status(400).json({ error: 'Account name is required' });
    return;
  }

  // Count transactions for this account
  const countRows = db.select({ count: sql<number>`count(*)` })
    .from(transactions)
    .where(eq(transactions.sourceAccount, account))
    .all();
  const txCount = countRows[0]?.count ?? 0;

  if (txCount === 0) {
    res.status(404).json({ error: 'Account niet gevonden' });
    return;
  }

  // Delete all transactions for this account
  db.delete(transactions)
    .where(eq(transactions.sourceAccount, account))
    .run();

  // Delete imports for this account
  db.delete(imports)
    .where(eq(imports.sourceAccount, account))
    .run();

  res.json({ deleted: txCount, account });
});

// Dashboard data
app.get('/api/dashboard/months', (req, res) => {
  const account = req.query.account as string | undefined;
  const months = getAvailableMonths(db, account);
  res.json(months);
});

app.get('/api/dashboard', (req, res) => {
  const month = req.query.month as string;
  const account = req.query.account as string | undefined;
  if (!month || !/^\d{4}-\d{2}$/.test(month)) {
    res.status(400).json({ error: 'month query param required (YYYY-MM)' });
    return;
  }
  const data = getDashboardData(db, month, account);
  res.json(data);
});

app.get('/api/dashboard/trends', (req, res) => {
  const monthCount = Math.min(parseInt(req.query.months as string) || 6, 24);
  const account = req.query.account as string | undefined;
  const data = getTrendData(db, monthCount, account);
  res.json(data);
});

// Cockpit data
app.get('/api/cockpit', (req, res) => {
  const month = req.query.month as string;
  const account = req.query.account as string | undefined;
  if (!month || !/^\d{4}-\d{2}$/.test(month)) {
    res.status(400).json({ error: 'month query param required (YYYY-MM)' });
    return;
  }
  const data = getCockpitData(db, month, account);
  res.json(data);
});

// Update category
app.patch('/api/categories/:id', (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (isNaN(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid category ID' });
    return;
  }

  const { name, color, isFixed } = req.body ?? {};
  const updates: Record<string, unknown> = {};

  if (typeof name === 'string' && name.trim()) updates.name = name.trim();
  if (typeof color === 'string') updates.color = color;
  if (typeof isFixed === 'number' && (isFixed === 0 || isFixed === 1)) updates.isFixed = isFixed;

  if (Object.keys(updates).length === 0) {
    res.status(400).json({ error: 'No valid fields to update' });
    return;
  }

  db.update(categories).set(updates).where(eq(categories.id, id)).run();
  const updated = db.select().from(categories).where(eq(categories.id, id)).get();

  if (!updated) {
    res.status(404).json({ error: 'Category not found' });
    return;
  }

  res.json(updated);
});

// Goals CRUD
app.get('/api/goals', (_req, res) => {
  const goals = getAllGoals(db);
  res.json(goals);
});

app.post('/api/goals', (req, res) => {
  const { name, type } = req.body ?? {};

  if (typeof name !== 'string' || !name.trim()) {
    res.status(400).json({ error: 'name is required' });
    return;
  }

  const validTypes = ['buffer', 'debt', 'saving', 'pension', 'investment'];
  if (!validTypes.includes(type)) {
    res.status(400).json({ error: `type must be one of: ${validTypes.join(', ')}` });
    return;
  }

  const goal = createGoal(db, {
    name: name.trim(),
    type,
    targetCents: typeof req.body.targetCents === 'number' ? req.body.targetCents : undefined,
    currentCents: typeof req.body.currentCents === 'number' ? req.body.currentCents : undefined,
    monthlyTargetCents: typeof req.body.monthlyTargetCents === 'number' ? req.body.monthlyTargetCents : undefined,
    monthlyPaymentCents: typeof req.body.monthlyPaymentCents === 'number' ? req.body.monthlyPaymentCents : undefined,
    interestRate: typeof req.body.interestRate === 'number' ? req.body.interestRate : undefined,
    priority: typeof req.body.priority === 'number' ? req.body.priority : undefined,
    icon: typeof req.body.icon === 'string' ? req.body.icon : undefined,
  });
  res.status(201).json(goal);
});

app.put('/api/goals/:id', (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (isNaN(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid goal ID' });
    return;
  }

  const body = req.body ?? {};
  const updates: Record<string, unknown> = {};
  if (typeof body.name === 'string' && body.name.trim()) updates.name = body.name.trim();
  if (typeof body.type === 'string') {
    const validTypes = ['buffer', 'debt', 'saving', 'pension', 'investment'];
    if (validTypes.includes(body.type)) updates.type = body.type;
  }
  if (typeof body.targetCents === 'number') updates.targetCents = body.targetCents;
  if (body.targetCents === null) updates.targetCents = null;
  if (typeof body.currentCents === 'number') updates.currentCents = body.currentCents;
  if (typeof body.monthlyTargetCents === 'number') updates.monthlyTargetCents = body.monthlyTargetCents;
  if (body.monthlyTargetCents === null) updates.monthlyTargetCents = null;
  if (typeof body.monthlyPaymentCents === 'number') updates.monthlyPaymentCents = body.monthlyPaymentCents;
  if (body.monthlyPaymentCents === null) updates.monthlyPaymentCents = null;
  if (typeof body.interestRate === 'number') updates.interestRate = body.interestRate;
  if (body.interestRate === null) updates.interestRate = null;
  if (typeof body.priority === 'number') updates.priority = body.priority;
  if (typeof body.icon === 'string') updates.icon = body.icon;
  if (body.icon === null) updates.icon = null;

  if (Object.keys(updates).length === 0) {
    res.status(400).json({ error: 'No valid fields to update' });
    return;
  }

  const updated = updateGoal(db, id, updates);
  if (!updated) {
    res.status(404).json({ error: 'Goal not found' });
    return;
  }
  res.json(updated);
});

app.delete('/api/goals/:id', (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (isNaN(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid goal ID' });
    return;
  }

  const result = deleteGoal(db, id);
  res.json(result);
});

// Monthly close
app.get('/api/monthly-plan', (req, res) => {
  const month = req.query.month as string;
  if (!month || !/^\d{4}-\d{2}$/.test(month)) {
    res.status(400).json({ error: 'month query param required (YYYY-MM)' });
    return;
  }
  const plan = getMonthlyPlan(db, month);
  res.json(plan);
});

app.post('/api/monthly-close', (req, res) => {
  const { month, goalStandings, nextMonthBudget, notes } = req.body ?? {};

  if (!month || !/^\d{4}-\d{2}$/.test(month)) {
    res.status(400).json({ error: 'month is required (YYYY-MM)' });
    return;
  }

  if (!Array.isArray(goalStandings)) {
    res.status(400).json({ error: 'goalStandings must be an array of { goalId, amountCents }' });
    return;
  }

  for (const s of goalStandings) {
    if (typeof s.goalId !== 'number' || typeof s.amountCents !== 'number') {
      res.status(400).json({ error: 'Each goalStanding must have numeric goalId and amountCents' });
      return;
    }
  }

  if (nextMonthBudget !== undefined && typeof nextMonthBudget !== 'number') {
    res.status(400).json({ error: 'nextMonthBudget must be a number' });
    return;
  }

  if (notes !== undefined && typeof notes !== 'string') {
    res.status(400).json({ error: 'notes must be a string' });
    return;
  }

  try {
    const result = closeMonth(db, month, goalStandings, nextMonthBudget, notes);
    res.json(result);
  } catch (err) {
    console.error('Monthly close failed:', err);
    res.status(500).json({ error: 'Monthly close failed' });
  }
});

// --- Bunq Sync ---

let lastSyncTime = 0;
const SYNC_COOLDOWN_MS = 60_000;

app.post('/api/sync/bunq', async (_req, res) => {
  if (!bunqConfigured()) {
    res.status(503).json({ error: 'BUNQ_API_KEY niet geconfigureerd' });
    return;
  }

  const now = Date.now();
  if (now - lastSyncTime < SYNC_COOLDOWN_MS) {
    res.status(429).json({ error: 'Even geduld — probeer het over een minuutje opnieuw' });
    return;
  }
  lastSyncTime = now;

  try {
    const transactions = await fetchRecentBunqTransactions(14);

    const result = importTransactions(db, transactions, 'bunq-api-sync', 'bunq', 'bunq-api');

    db.insert(syncLogs).values({
      source: 'bunq',
      status: 'success',
      transactionsFetched: transactions.length,
    }).run();

    res.json({
      fetched: transactions.length,
      imported: result.imported,
      skipped: result.skipped,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error('Bunq sync failed:', message);

    try {
      db.insert(syncLogs).values({
        source: 'bunq',
        status: 'error',
        errorMessage: message,
      }).run();
    } catch (logErr) {
      console.error('Failed to write sync log:', logErr);
    }

    const clientMessage = err instanceof BunqApiError && err.statusCode === 401
      ? 'Bunq sessie verlopen — probeer opnieuw'
      : 'Synchronisatie met Bunq mislukt';
    res.status(500).json({ error: clientMessage });
  }
});

app.get('/api/sync/last', (_req, res) => {
  const last = db.select()
    .from(syncLogs)
    .orderBy(desc(syncLogs.createdAt))
    .limit(1)
    .all();

  res.json(last[0] ?? null);
});

// Serve static files in production
if (process.env.NODE_ENV === 'production') {
  const distPath = path.resolve(new URL('.', import.meta.url).pathname, '../dist');
  app.use(express.static(distPath));
  app.get(/^\/(?!api\/).*$/, (_req, res) => {
    res.sendFile(path.join(distPath, 'index.html'));
  });
}

const PORT = process.env.PORT ?? 3001;
app.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
});
