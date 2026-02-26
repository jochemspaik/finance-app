import express from 'express';
import path from 'path';
import { db } from './db/index.ts';
import { seedCategories } from './db/seed.ts';
import { eq, desc, sql } from 'drizzle-orm';
import { categories, transactions, imports } from './db/schema.ts';
import { importTransactions } from './import.ts';
import { createRuleFromCorrection } from './categorize.ts';
import { getDashboardData, getAvailableMonths, getAvailableAccounts, getTrendData } from './dashboard.ts';
import { aiCategorizeUncategorized, applyAiDecisions, validateDecisions, aiAvailable } from './ai-categorize.ts';


const app = express();
app.use(express.json({ limit: '10mb' }));

// Seed categories on startup
seedCategories();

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
