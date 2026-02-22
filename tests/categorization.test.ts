import { describe, it, expect, beforeEach } from 'vitest';
import { createTestDb, type TestDb } from './helpers/testDb.ts';
import { categorizeTransaction, applyCategorizationRules, createRuleFromCorrection } from '../server/categorize.ts';
import * as schema from '../server/db/schema.ts';

describe('categorization engine', () => {
  let db: TestDb;
  let groceryCatId: number;
  let diningCatId: number;

  beforeEach(() => {
    db = createTestDb();

    // Seed categories
    const grocery = db.insert(schema.categories).values({ name: 'Boodschappen', color: '#4ade80' }).returning().all();
    groceryCatId = grocery[0].id;
    const dining = db.insert(schema.categories).values({ name: 'Uit eten', color: '#fb923c' }).returning().all();
    diningCatId = dining[0].id;
  });

  describe('categorizeTransaction', () => {
    it('matches a rule by description contains', () => {
      db.insert(schema.categorizationRules).values({
        pattern: 'albert heijn',
        matchType: 'contains',
        categoryId: groceryCatId,
        source: 'user_correction',
        hitCount: 0,
      }).run();

      const result = categorizeTransaction(db, 'Albert Heijn Purmerend');
      expect(result).toBe(groceryCatId);
    });

    it('returns null when no rule matches', () => {
      const result = categorizeTransaction(db, 'Unknown Store XYZ');
      expect(result).toBeNull();
    });

    it('first match wins (highest hit_count)', () => {
      // Rule with lower hit_count
      db.insert(schema.categorizationRules).values({
        pattern: 'restaurant',
        matchType: 'contains',
        categoryId: diningCatId,
        source: 'user_correction',
        hitCount: 5,
      }).run();

      // Rule with higher hit_count — this should win
      db.insert(schema.categorizationRules).values({
        pattern: 'restaurant',
        matchType: 'contains',
        categoryId: groceryCatId,
        source: 'user_correction',
        hitCount: 10,
      }).run();

      const result = categorizeTransaction(db, 'Restaurant De Beren');
      expect(result).toBe(groceryCatId);
    });

    it('increments hit_count when a rule matches', () => {
      db.insert(schema.categorizationRules).values({
        pattern: 'albert heijn',
        matchType: 'contains',
        categoryId: groceryCatId,
        source: 'user_correction',
        hitCount: 3,
      }).run();

      categorizeTransaction(db, 'Albert Heijn Purmerend');

      const rules = db.select().from(schema.categorizationRules).all();
      expect(rules[0].hitCount).toBe(4);
    });

    it('is case-insensitive', () => {
      db.insert(schema.categorizationRules).values({
        pattern: 'lidl',
        matchType: 'contains',
        categoryId: groceryCatId,
        source: 'user_correction',
        hitCount: 0,
      }).run();

      expect(categorizeTransaction(db, 'LIDL SANSEN')).toBe(groceryCatId);
    });
  });

  describe('applyCategorizationRules', () => {
    it('categorizes matching transactions and increments hit_count', () => {
      db.insert(schema.categorizationRules).values({
        pattern: 'albert heijn',
        matchType: 'contains',
        categoryId: groceryCatId,
        source: 'user_correction',
        hitCount: 0,
      }).run();

      // Insert a transaction
      db.insert(schema.transactions).values({
        date: '2025-01-01',
        description: 'Albert Heijn Purmerend',
        amountCents: -2500,
        sourceAccount: 'bunq-prive',
        dedupHash: 'hash-1',
      }).run();

      applyCategorizationRules(db);

      const tx = db.select().from(schema.transactions).all();
      expect(tx[0].categoryId).toBe(groceryCatId);

      const rules = db.select().from(schema.categorizationRules).all();
      expect(rules[0].hitCount).toBe(1);
    });

    it('skips already categorized transactions', () => {
      db.insert(schema.categorizationRules).values({
        pattern: 'albert heijn',
        matchType: 'contains',
        categoryId: groceryCatId,
        source: 'user_correction',
        hitCount: 0,
      }).run();

      // Insert a transaction that's already categorized
      db.insert(schema.transactions).values({
        date: '2025-01-01',
        description: 'Albert Heijn Purmerend',
        amountCents: -2500,
        sourceAccount: 'bunq-prive',
        dedupHash: 'hash-2',
        categoryId: diningCatId, // already categorized differently
      }).run();

      applyCategorizationRules(db);

      const tx = db.select().from(schema.transactions).all();
      expect(tx[0].categoryId).toBe(diningCatId); // unchanged
    });
  });

  describe('createRuleFromCorrection', () => {
    it('creates a new rule from user correction', () => {
      createRuleFromCorrection(db, 'albert heijn', groceryCatId);

      const rules = db.select().from(schema.categorizationRules).all();
      expect(rules).toHaveLength(1);
      expect(rules[0].pattern).toBe('albert heijn');
      expect(rules[0].matchType).toBe('contains');
      expect(rules[0].categoryId).toBe(groceryCatId);
      expect(rules[0].source).toBe('user_correction');
    });

    it('does not duplicate existing rule (unique constraint)', () => {
      createRuleFromCorrection(db, 'albert heijn', groceryCatId);
      createRuleFromCorrection(db, 'albert heijn', groceryCatId); // same rule again

      const rules = db.select().from(schema.categorizationRules).all();
      expect(rules).toHaveLength(1);
    });
  });
});
