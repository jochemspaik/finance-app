import { db, type Db } from './index.ts';
import { categories, goals } from './schema.ts';
import { eq, inArray, isNull } from 'drizzle-orm';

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
  for (const cat of toAdd) {
    db.insert(categories).values(cat).run();
  }
  if (toAdd.length > 0) {
    console.log(`Seeded ${toAdd.length} new categories (${existing.length} already existed)`);
  }

  // Fix categories without a color
  const colorless = db.select({ id: categories.id })
    .from(categories)
    .where(isNull(categories.color))
    .all();
  const fallbackColors = ['#f472b6', '#fb923c', '#a78bfa', '#34d399', '#60a5fa', '#fbbf24', '#e879f9', '#2dd4bf'];
  for (const cat of colorless) {
    const color = fallbackColors[cat.id % fallbackColors.length];
    db.update(categories).set({ color }).where(eq(categories.id, cat.id)).run();
  }
  if (colorless.length > 0) {
    console.log(`Assigned colors to ${colorless.length} categories`);
  }
}

const INITIAL_GOALS = [
  { name: 'Lopende rekening', type: 'buffer', targetCents: 100000, currentCents: 28000, priority: 1, icon: '\uD83C\uDFE6' },
  { name: 'DUO schuld', type: 'debt', targetCents: 0, currentCents: 4336000, monthlyPaymentCents: 40400, interestRate: 2.95, priority: 2, icon: '\uD83C\uDF93' },
  { name: 'Noodfonds', type: 'saving', targetCents: 2850000, currentCents: 0, priority: 3, icon: '\uD83D\uDEE1\uFE0F' },
  { name: 'Pensioen', type: 'pension', monthlyTargetCents: 96000, currentCents: 0, priority: 4, icon: '\uD83D\uDC74' },
  { name: 'Sparen Maya', type: 'saving', monthlyTargetCents: 10000, currentCents: 0, priority: 5, icon: '\uD83D\uDC76' },
  { name: 'Crypto (Bitvavo)', type: 'investment', currentCents: 128400, priority: 6, icon: '\u20BF' },
  { name: 'Meesman (holding)', type: 'investment', currentCents: 1594200, priority: 7, icon: '\uD83D\uDCC8' },
];

const FIXED_CATEGORY_NAMES = ['Wonen', 'Abonnementen', 'Verzekeringen', 'Boekhouding', 'Belasting'];

export function seedGoals(d: Db = db) {
  const existing = d.select({ name: goals.name }).from(goals).all();
  const existingNames = new Set(existing.map(g => g.name));

  const toAdd = INITIAL_GOALS.filter(g => !existingNames.has(g.name));
  for (const goal of toAdd) {
    d.insert(goals).values(goal).run();
  }
  if (toAdd.length > 0) {
    console.log(`Seeded ${toAdd.length} new goals (${existing.length} already existed)`);
  }
}

export function backfillFixedCategories(d: Db = db) {
  d.update(categories)
    .set({ isFixed: 1 })
    .where(inArray(categories.name, FIXED_CATEGORY_NAMES))
    .run();
}

// Allow running directly: tsx server/db/seed.ts
if (import.meta.url === `file://${process.argv[1]}`) {
  seedCategories();
  seedGoals();
  backfillFixedCategories();
}
