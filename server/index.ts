import express from 'express';
import path from 'path';
import { db } from './db/index.ts';
import { seedCategories, seedGoals, backfillFixedCategories } from './db/seed.ts';
import { eq, desc, sql } from 'drizzle-orm';
import { categories, transactions, imports } from './db/schema.ts';
import { importTransactions } from './import.ts';
import { createRuleFromCorrection } from './categorize.ts';
import { getDashboardData, getAvailableMonths, getAvailableAccounts, getTrendData, getCockpitData } from './dashboard.ts';
import { aiCategorizeUncategorized, applyAiDecisions, validateDecisions, aiAvailable } from './ai-categorize.ts';
import { getAllGoals, createGoal, updateGoal, deleteGoal, createSnapshot, getSnapshots } from './goals.ts';
import { getMonthlyPlan, closeMonth } from './monthly-close.ts';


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

  const validFormats = ['revolut', 'bunq'];
  if (!validFormats.includes(sourceFormat)) {
    res.status(400).json({ error: `sourceFormat must be one of: ${validFormats.join(', ')}` });
    return;
  }

  const validAccounts = ['revolut-holdings', 'bunq-prive'];
  if (!validAccounts.includes(sourceAccount)) {
    res.status(400).json({ error: `sourceAccount must be one of: ${validAccounts.join(', ')}` });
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

  const { categoryId, rulePattern } = req.body ?? {};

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

  res.json({ ok: true });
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

  const validAccounts = ['revolut-holdings', 'bunq-prive'];
  if (!validAccounts.includes(account)) {
    res.status(400).json({ error: `Invalid account. Must be one of: ${validAccounts.join(', ')}` });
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

  const goal = createGoal(db, { ...req.body, name: name.trim() });
  res.status(201).json(goal);
});

app.put('/api/goals/:id', (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (isNaN(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid goal ID' });
    return;
  }

  const updated = updateGoal(db, id, req.body);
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

app.post('/api/goals/:id/snapshots', (req, res) => {
  const goalId = parseInt(req.params.id, 10);
  if (isNaN(goalId) || goalId <= 0) {
    res.status(400).json({ error: 'Invalid goal ID' });
    return;
  }

  const { month, amountCents } = req.body ?? {};

  if (typeof month !== 'string' || !/^\d{4}-\d{2}$/.test(month)) {
    res.status(400).json({ error: 'month must be in YYYY-MM format' });
    return;
  }

  if (typeof amountCents !== 'number') {
    res.status(400).json({ error: 'amountCents must be a number' });
    return;
  }

  try {
    const snap = createSnapshot(db, goalId, month, amountCents);
    res.status(201).json(snap);
  } catch (err) {
    res.status(409).json({ error: 'Snapshot already exists for this goal and month' });
  }
});

app.get('/api/goals/:id/snapshots', (req, res) => {
  const goalId = parseInt(req.params.id, 10);
  if (isNaN(goalId) || goalId <= 0) {
    res.status(400).json({ error: 'Invalid goal ID' });
    return;
  }

  const snapshots = getSnapshots(db, goalId);
  res.json(snapshots);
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

  try {
    const result = closeMonth(db, month, goalStandings, nextMonthBudget, notes);
    res.json(result);
  } catch (err) {
    console.error('Monthly close failed:', err);
    res.status(500).json({ error: 'Monthly close failed' });
  }
});

// Serve static files in production
if (process.env.NODE_ENV === 'production') {
  const distPath = path.resolve(import.meta.dirname, '../dist');
  app.use(express.static(distPath));
  app.get('*', (_req, res) => {
    res.sendFile(path.join(distPath, 'index.html'));
  });
}

const PORT = process.env.PORT ?? 3001;
app.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
});
