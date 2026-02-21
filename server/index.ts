import express from 'express';
import path from 'path';
import { db } from './db/index.ts';
import { seedCategories } from './db/seed.ts';
import { categories } from './db/schema.ts';

const app = express();
app.use(express.json());

// Seed categories on startup
seedCategories();

// Health check
app.get('/api/health', (_req, res) => {
  const cats = db.select().from(categories).all();
  res.json({ status: 'ok', categories: cats.length });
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
