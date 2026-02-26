import { describe, it, expect, beforeEach } from 'vitest';
import { count, eq, inArray } from 'drizzle-orm';
import { goals, categories } from '../server/db/schema.ts';
import { createTestDb, type TestDb } from './helpers/testDb.ts';
import { seedGoals, backfillFixedCategories } from '../server/db/seed.ts';

describe('seedGoals', () => {
  let db: TestDb;

  beforeEach(() => {
    db = createTestDb();
  });

  it('creates 7 goals', () => {
    seedGoals(db);

    const result = db.select({ value: count() }).from(goals).all();
    expect(result[0].value).toBe(7);
  });

  it('is idempotent — running twice does not duplicate', () => {
    seedGoals(db);
    seedGoals(db);

    const result = db.select({ value: count() }).from(goals).all();
    expect(result[0].value).toBe(7);
  });

  it('inserts correct data for DUO schuld', () => {
    seedGoals(db);

    const duo = db.select().from(goals).where(eq(goals.name, 'DUO schuld')).all();
    expect(duo).toHaveLength(1);
    expect(duo[0].type).toBe('debt');
    expect(duo[0].targetCents).toBe(0);
    expect(duo[0].currentCents).toBe(4336000);
    expect(duo[0].monthlyPaymentCents).toBe(40400);
    expect(duo[0].interestRate).toBe(2.95);
    expect(duo[0].priority).toBe(2);
    expect(duo[0].icon).toBe('\uD83C\uDF93');
  });
});

describe('backfillFixedCategories', () => {
  let db: TestDb;

  beforeEach(() => {
    db = createTestDb();
  });

  it('sets is_fixed=1 on known fixed categories', () => {
    const fixedNames = ['Wonen', 'Abonnementen', 'Verzekeringen', 'Boekhouding', 'Belasting'];
    for (const name of fixedNames) {
      db.insert(categories).values({ name }).run();
    }

    backfillFixedCategories(db);

    const fixed = db.select().from(categories).where(eq(categories.isFixed, 1)).all();
    expect(fixed).toHaveLength(5);
    const names = fixed.map(c => c.name).sort();
    expect(names).toEqual(fixedNames.sort());
  });

  it('does not touch other categories', () => {
    db.insert(categories).values({ name: 'Wonen' }).run();
    db.insert(categories).values({ name: 'Boodschappen' }).run();
    db.insert(categories).values({ name: 'Shopping' }).run();

    backfillFixedCategories(db);

    const boodschappen = db.select().from(categories).where(eq(categories.name, 'Boodschappen')).all();
    expect(boodschappen[0].isFixed).toBe(0);

    const shopping = db.select().from(categories).where(eq(categories.name, 'Shopping')).all();
    expect(shopping[0].isFixed).toBe(0);
  });

  it('is idempotent', () => {
    db.insert(categories).values({ name: 'Wonen' }).run();

    backfillFixedCategories(db);
    backfillFixedCategories(db);

    const wonen = db.select().from(categories).where(eq(categories.name, 'Wonen')).all();
    expect(wonen[0].isFixed).toBe(1);
  });
});
