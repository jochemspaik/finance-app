import { describe, it, expect, beforeEach } from 'vitest';
import { createTestDb, type TestDb } from './helpers/testDb.ts';
import * as schema from '../server/db/schema.ts';
import { eq } from 'drizzle-orm';

describe('category update (PATCH)', () => {
  let db: TestDb;
  let catId: number;

  beforeEach(() => {
    db = createTestDb();
    catId = db.insert(schema.categories).values({ name: 'Boodschappen', color: '#4ade80' }).returning().all()[0].id;
  });

  it('can update isFixed on a category', () => {
    // Default isFixed is 0
    const before = db.select().from(schema.categories).where(eq(schema.categories.id, catId)).get()!;
    expect(before.isFixed).toBe(0);

    db.update(schema.categories).set({ isFixed: 1 }).where(eq(schema.categories.id, catId)).run();

    const after = db.select().from(schema.categories).where(eq(schema.categories.id, catId)).get()!;
    expect(after.isFixed).toBe(1);
  });

  it('can update name', () => {
    db.update(schema.categories).set({ name: 'Supermarkt' }).where(eq(schema.categories.id, catId)).run();

    const updated = db.select().from(schema.categories).where(eq(schema.categories.id, catId)).get()!;
    expect(updated.name).toBe('Supermarkt');
  });

  it('can update color', () => {
    db.update(schema.categories).set({ color: '#ff0000' }).where(eq(schema.categories.id, catId)).run();

    const updated = db.select().from(schema.categories).where(eq(schema.categories.id, catId)).get()!;
    expect(updated.color).toBe('#ff0000');
  });

  it('returns updated category after update', () => {
    db.update(schema.categories).set({ name: 'Nieuw', color: '#123456', isFixed: 1 }).where(eq(schema.categories.id, catId)).run();

    const updated = db.select().from(schema.categories).where(eq(schema.categories.id, catId)).get()!;
    expect(updated.name).toBe('Nieuw');
    expect(updated.color).toBe('#123456');
    expect(updated.isFixed).toBe(1);
  });

  it('partial update leaves other fields unchanged', () => {
    // Only update isFixed, name and color should remain
    db.update(schema.categories).set({ isFixed: 1 }).where(eq(schema.categories.id, catId)).run();

    const updated = db.select().from(schema.categories).where(eq(schema.categories.id, catId)).get()!;
    expect(updated.name).toBe('Boodschappen');
    expect(updated.color).toBe('#4ade80');
    expect(updated.isFixed).toBe(1);
  });
});
