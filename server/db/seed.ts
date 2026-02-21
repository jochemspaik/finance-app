import { db } from './index.ts';
import { categories } from './schema.ts';
import { count } from 'drizzle-orm';

const DEFAULT_CATEGORIES = [
  { name: 'Boodschappen', color: '#4ade80' },
  { name: 'Uit eten', color: '#fb923c' },
  { name: 'Vervoer', color: '#60a5fa' },
  { name: 'Wonen', color: '#a78bfa' },
  { name: 'Abonnementen', color: '#f472b6' },
  { name: 'Verzekeringen', color: '#94a3b8' },
  { name: 'Gezondheid', color: '#2dd4bf' },
  { name: 'Shopping', color: '#e879f9' },
  { name: 'Persoonlijk', color: '#fbbf24' },
  { name: 'Inkomen', color: '#34d399' },
  { name: 'Sparen/Beleggen', color: '#818cf8' },
  { name: 'Transfer', color: '#d1d5db' },
  { name: 'Overig', color: '#9ca3af' },
];

export function seedCategories() {
  const rows = db.select({ value: count() }).from(categories).all();
  if (rows.length > 0 && rows[0].value > 0) return;

  for (const cat of DEFAULT_CATEGORIES) {
    db.insert(categories).values(cat).run();
  }
  console.log(`Seeded ${DEFAULT_CATEGORIES.length} default categories`);
}

// Allow running directly: tsx server/db/seed.ts
if (import.meta.url === `file://${process.argv[1]}`) {
  seedCategories();
}
