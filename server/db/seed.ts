import { db } from './index.ts';
import { categories } from './schema.ts';
import { count } from 'drizzle-orm';

const DEFAULT_CATEGORIES = [
  // Persoonlijk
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
  // Zakelijk
  { name: 'Boekhouding', color: '#7dd3fc' },
  { name: 'Opleiding', color: '#c4b5fd' },
  { name: 'Belasting', color: '#fca5a5' },
  { name: 'Kantoor/Werkplek', color: '#bef264' },
  { name: 'Software/Tools', color: '#67e8f9' },
  // Catch-all
  { name: 'Overig', color: '#9ca3af' },
];

export function seedCategories() {
  const existing = db.select({ name: categories.name }).from(categories).all();
  const existingNames = new Set(existing.map(c => c.name));

  const toAdd = DEFAULT_CATEGORIES.filter(c => !existingNames.has(c.name));
  if (toAdd.length === 0) return;

  for (const cat of toAdd) {
    db.insert(categories).values(cat).run();
  }
  console.log(`Seeded ${toAdd.length} new categories (${existing.length} already existed)`);
}

// Allow running directly: tsx server/db/seed.ts
if (import.meta.url === `file://${process.argv[1]}`) {
  seedCategories();
}
