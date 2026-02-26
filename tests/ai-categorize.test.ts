// @vitest-environment node
import { describe, it, expect, beforeEach } from 'vitest';
import { createTestDb, type TestDb } from './helpers/testDb.ts';
import * as schema from '../server/db/schema.ts';
import {
  buildPrompt,
  parseResponse,
  applyAiDecisions,
  validateDecisions,
  type AiSuggestion,
} from '../server/ai-categorize.ts';

describe('AI categorization — pure functions', () => {
  const categoryNames = ['Boodschappen', 'Uit eten', 'Transport', 'Transfer'];

  describe('buildPrompt', () => {
    it('returns correct format with transactions, categories, rule context', () => {
      const transactions = [
        { id: 1, date: '2025-01-01', description: 'Albert Heijn Purmerend', amountCents: -2500 },
        { id: 2, date: '2025-01-02', description: 'Shell Tankstation', amountCents: -6500 },
      ];
      const ruleContext = 'albert heijn → Boodschappen';

      const { system, user } = buildPrompt(transactions, categoryNames, ruleContext);

      expect(system).toContain('Nederlandse banktransactie-categoriseerder');
      expect(system).toContain(ruleContext);
      expect(system).toContain('Transfer');
      expect(user).toContain('Albert Heijn Purmerend');
      expect(user).toContain('Shell Tankstation');
      // Should include all category names
      expect(user).toContain('Boodschappen');
      expect(user).toContain('Uit eten');
    });

    it('includes amounts in EUR format', () => {
      const transactions = [
        { id: 1, date: '2025-01-01', description: 'Albert Heijn', amountCents: -2500 },
        { id: 2, date: '2025-01-01', description: 'Salary', amountCents: 350000 },
      ];

      const { user } = buildPrompt(transactions, categoryNames, '');

      // Should contain EUR-formatted amounts
      expect(user).toContain('-25.00');
      expect(user).toContain('3500.00');
    });

    it('includes rule context string in system prompt', () => {
      const transactions = [
        { id: 1, date: '2025-01-01', description: 'Test', amountCents: -100 },
      ];
      const ruleContext = 'lidl → Boodschappen\nshell → Transport';

      const { system } = buildPrompt(transactions, categoryNames, ruleContext);

      expect(system).toContain('lidl → Boodschappen');
      expect(system).toContain('shell → Transport');
    });
  });

  describe('parseResponse', () => {
    it('maps valid Claude response to AiSuggestion[]', () => {
      const transactions = [
        { id: 1, date: '2025-01-01', description: 'Albert Heijn Purmerend', amountCents: -2500 },
        { id: 2, date: '2025-01-02', description: 'Shell Tankstation', amountCents: -6500 },
      ];

      const claudeResponse = {
        results: [
          { transactionId: 1, category: 'Boodschappen' },
          { transactionId: 2, category: 'Transport' },
        ],
      };

      const categoryMap = new Map<string, number>([
        ['boodschappen', 1],
        ['uit eten', 2],
        ['transport', 3],
        ['transfer', 4],
      ]);

      const suggestions = parseResponse(claudeResponse, transactions, categoryMap);

      expect(suggestions).toHaveLength(2);
      expect(suggestions[0]).toEqual({
        transactionId: 1,
        date: '2025-01-01',
        description: 'Albert Heijn Purmerend',
        amountCents: -2500,
        suggestedCategoryId: 1,
        suggestedCategoryName: 'Boodschappen',
      });
      expect(suggestions[1]).toEqual({
        transactionId: 2,
        date: '2025-01-02',
        description: 'Shell Tankstation',
        amountCents: -6500,
        suggestedCategoryId: 3,
        suggestedCategoryName: 'Transport',
      });
    });

    it('returns null for unknown category names (hallucination guard)', () => {
      const transactions = [
        { id: 1, date: '2025-01-01', description: 'Mystery Store', amountCents: -1000 },
      ];

      const claudeResponse = {
        results: [
          { transactionId: 1, category: 'Verzekeringen' }, // not in our list
        ],
      };

      const categoryMap = new Map<string, number>([
        ['boodschappen', 1],
        ['transport', 2],
      ]);

      const suggestions = parseResponse(claudeResponse, transactions, categoryMap);

      expect(suggestions).toHaveLength(1);
      expect(suggestions[0].suggestedCategoryId).toBeNull();
      expect(suggestions[0].suggestedCategoryName).toBeNull();
    });

    it('is case-insensitive on category name matching', () => {
      const transactions = [
        { id: 1, date: '2025-01-01', description: 'Albert Heijn', amountCents: -2500 },
      ];

      const claudeResponse = {
        results: [
          { transactionId: 1, category: 'BOODSCHAPPEN' },
        ],
      };

      const categoryMap = new Map<string, number>([
        ['boodschappen', 1],
      ]);

      const suggestions = parseResponse(claudeResponse, transactions, categoryMap);

      expect(suggestions[0].suggestedCategoryId).toBe(1);
      expect(suggestions[0].suggestedCategoryName).toBe('BOODSCHAPPEN');
    });

    it('handles empty results array', () => {
      const transactions = [
        { id: 1, date: '2025-01-01', description: 'Test', amountCents: -100 },
      ];

      const claudeResponse = { results: [] };

      const categoryMap = new Map<string, number>([
        ['boodschappen', 1],
      ]);

      const suggestions = parseResponse(claudeResponse, transactions, categoryMap);

      // Transactions not in response should get null suggestions
      expect(suggestions).toHaveLength(1);
      expect(suggestions[0].suggestedCategoryId).toBeNull();
      expect(suggestions[0].suggestedCategoryName).toBeNull();
    });

    it('handles missing transaction IDs in response', () => {
      const transactions = [
        { id: 1, date: '2025-01-01', description: 'Albert Heijn', amountCents: -2500 },
        { id: 2, date: '2025-01-02', description: 'Shell Tankstation', amountCents: -6500 },
        { id: 3, date: '2025-01-03', description: 'Unknown Store', amountCents: -1000 },
      ];

      // Claude only returns 2 of 3
      const claudeResponse = {
        results: [
          { transactionId: 1, category: 'Boodschappen' },
          { transactionId: 3, category: 'Transport' },
        ],
      };

      const categoryMap = new Map<string, number>([
        ['boodschappen', 1],
        ['transport', 3],
      ]);

      const suggestions = parseResponse(claudeResponse, transactions, categoryMap);

      expect(suggestions).toHaveLength(3);
      // tx 2 was not in response — should have null
      expect(suggestions[1].transactionId).toBe(2);
      expect(suggestions[1].suggestedCategoryId).toBeNull();
      expect(suggestions[1].suggestedCategoryName).toBeNull();
    });

    it('handles null category in response', () => {
      const transactions = [
        { id: 1, date: '2025-01-01', description: 'Vague description', amountCents: -100 },
      ];

      const claudeResponse = {
        results: [
          { transactionId: 1, category: null },
        ],
      };

      const categoryMap = new Map<string, number>([
        ['boodschappen', 1],
      ]);

      const suggestions = parseResponse(claudeResponse, transactions, categoryMap);

      expect(suggestions[0].suggestedCategoryId).toBeNull();
      expect(suggestions[0].suggestedCategoryName).toBeNull();
    });
  });
});

describe('AI categorization — apply decisions', () => {
  let db: TestDb;
  let groceryCatId: number;
  let diningCatId: number;

  beforeEach(() => {
    db = createTestDb();

    const grocery = db.insert(schema.categories).values({ name: 'Boodschappen', color: '#4ade80' }).returning().all();
    groceryCatId = grocery[0].id;
    const dining = db.insert(schema.categories).values({ name: 'Uit eten', color: '#fb923c' }).returning().all();
    diningCatId = dining[0].id;
  });

  it('updates transaction categories', () => {
    db.insert(schema.transactions).values([
      { date: '2025-01-01', description: 'Albert Heijn', amountCents: -2500, sourceAccount: 'bunq-prive', dedupHash: 'h1' },
      { date: '2025-01-02', description: 'Restaurant De Beren', amountCents: -4500, sourceAccount: 'bunq-prive', dedupHash: 'h2' },
    ]).run();

    const decisions = [
      { transactionId: 1, categoryId: groceryCatId, description: 'Albert Heijn' },
      { transactionId: 2, categoryId: diningCatId, description: 'Restaurant De Beren' },
    ];

    const applied = applyAiDecisions(db, decisions);

    expect(applied).toBe(2);

    const txs = db.select().from(schema.transactions).all();
    expect(txs[0].categoryId).toBe(groceryCatId);
    expect(txs[1].categoryId).toBe(diningCatId);
  });

  it('creates rules from each decision', () => {
    db.insert(schema.transactions).values({
      date: '2025-01-01', description: 'Albert Heijn', amountCents: -2500,
      sourceAccount: 'bunq-prive', dedupHash: 'h1',
    }).run();

    applyAiDecisions(db, [
      { transactionId: 1, categoryId: groceryCatId, description: 'Albert Heijn' },
    ]);

    const rules = db.select().from(schema.categorizationRules).all();
    expect(rules).toHaveLength(1);
    expect(rules[0].pattern).toBe('albert heijn');
    expect(rules[0].categoryId).toBe(groceryCatId);
  });

  it('skips already-categorized transactions (idempotent)', () => {
    db.insert(schema.transactions).values({
      date: '2025-01-01', description: 'Albert Heijn', amountCents: -2500,
      sourceAccount: 'bunq-prive', dedupHash: 'h1',
      categoryId: diningCatId, // already categorized
    }).run();

    const applied = applyAiDecisions(db, [
      { transactionId: 1, categoryId: groceryCatId, description: 'Albert Heijn' },
    ]);

    expect(applied).toBe(0);

    // Category should be unchanged
    const txs = db.select().from(schema.transactions).all();
    expect(txs[0].categoryId).toBe(diningCatId);
  });

  describe('validateDecisions', () => {
    it('rejects missing fields', () => {
      expect(validateDecisions([{ transactionId: 1 }])).toBe(false);
      expect(validateDecisions([{ categoryId: 1 }])).toBe(false);
      expect(validateDecisions([{ transactionId: 'abc', categoryId: 1, description: 'x' }])).toBe(false);
      expect(validateDecisions([{ transactionId: 1, categoryId: 'abc', description: 'x' }])).toBe(false);
    });

    it('rejects empty decisions array', () => {
      expect(validateDecisions([])).toBe(false);
    });

    it('accepts valid decisions', () => {
      expect(validateDecisions([
        { transactionId: 1, categoryId: 2, description: 'Test' },
      ])).toBe(true);
    });
  });
});
