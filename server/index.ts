import express from 'express';
import path from 'path';
import { db } from './db/index.ts';
import { seedCategories } from './db/seed.ts';
import { categories, transactions } from './db/schema.ts';
import { importTransactions } from './import.ts';
import type { NormalizedTransaction } from '../src/lib/parsers/types.ts';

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
  const { transactions: txs, filename, sourceFormat, sourceAccount } = req.body as {
    transactions: NormalizedTransaction[];
    filename: string;
    sourceFormat: string;
    sourceAccount: string;
  };

  if (!txs || !Array.isArray(txs) || txs.length === 0) {
    res.status(400).json({ error: 'No transactions provided' });
    return;
  }

  const result = importTransactions(db, txs, filename, sourceFormat, sourceAccount);
  res.json(result);
});

// Get all transactions
app.get('/api/transactions', (_req, res) => {
  const rows = db.select().from(transactions).all();
  res.json(rows);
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
