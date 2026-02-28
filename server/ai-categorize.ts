import dotenv from 'dotenv';
dotenv.config({ override: true });
import Anthropic from '@anthropic-ai/sdk';
import { eq, isNull, and } from 'drizzle-orm';
import type { Db } from './db/index.ts';
import * as schema from './db/schema.ts';
import { loadRules, createRuleFromCorrection } from './categorize.ts';

// --- Types ---

export interface AiSuggestion {
  transactionId: number;
  date: string;
  description: string;
  amountCents: number;
  suggestedCategoryId: number | null;
  suggestedCategoryName: string | null;
}

export interface PromptTransaction {
  id: number;
  date: string;
  description: string;
  amountCents: number;
}

export interface PromptResult {
  system: string;
  user: string;
}

export interface AiDecision {
  transactionId: number;
  categoryId: number;
  description: string;
}

// --- Singleton Anthropic client ---

const apiKey = process.env.ANTHROPIC_API_KEY;
export const aiAvailable = !!apiKey;

const client = apiKey ? new Anthropic({ apiKey }) : null;

const BATCH_SIZE = 80;

// --- Pure functions (testable without SDK) ---

export function buildPrompt(
  transactions: PromptTransaction[],
  categoryNames: string[],
  ruleContext: string,
): PromptResult {
  const system = `Je bent een Nederlandse banktransactie-categoriseerder.
Categoriseer elke transactie in precies één categorie.
Gebruik null als je onzeker bent.
Bestaande regels die al werken: ${ruleContext}
Volg deze regels waar mogelijk.
Let op: Overboekingen tussen eigen rekeningen moeten als "Transfer" worden gecategoriseerd.`;

  const txLines = transactions.map(tx => {
    const euros = (tx.amountCents / 100).toFixed(2);
    return `- id=${tx.id} | ${euros} EUR | ${tx.description}`;
  }).join('\n');

  const user = `Categorieën: ${categoryNames.join(', ')}

Transacties:
${txLines}`;

  return { system, user };
}

export function parseResponse(
  response: { results: Array<{ transactionId: number; category: string | null }> },
  transactions: PromptTransaction[],
  categoryMap: Map<string, number>, // lowercased name → id
): AiSuggestion[] {
  // Build a lookup from response
  const responseMap = new Map<number, string | null>();
  for (const r of response.results) {
    responseMap.set(r.transactionId, r.category);
  }

  return transactions.map(tx => {
    const categoryName = responseMap.get(tx.id) ?? null;

    let suggestedCategoryId: number | null = null;
    let suggestedCategoryName: string | null = null;

    if (categoryName !== null) {
      const id = categoryMap.get(categoryName.toLowerCase());
      if (id !== undefined) {
        // Valid category — keep it
        suggestedCategoryId = id;
        suggestedCategoryName = categoryName;
      }
      // If id is undefined, it's a hallucinated category — leave as null
    }

    return {
      transactionId: tx.id,
      date: tx.date,
      description: tx.description,
      amountCents: tx.amountCents,
      suggestedCategoryId,
      suggestedCategoryName,
    };
  });
}

export function validateDecisions(decisions: unknown[]): decisions is AiDecision[] {
  if (!Array.isArray(decisions) || decisions.length === 0) return false;

  return decisions.every(d => {
    if (typeof d !== 'object' || d === null) return false;
    const obj = d as Record<string, unknown>;
    return (
      typeof obj.transactionId === 'number' &&
      typeof obj.categoryId === 'number' &&
      typeof obj.description === 'string'
    );
  });
}

export function applyAiDecisions(db: Db, decisions: AiDecision[]): number {
  // Verify all categoryIds exist
  const validCategoryIds = new Set(
    db.select({ id: schema.categories.id }).from(schema.categories).all().map(c => c.id),
  );

  let applied = 0;

  for (const decision of decisions) {
    if (!validCategoryIds.has(decision.categoryId)) continue;

    // Idempotent: only update if not already categorized
    const result = db.update(schema.transactions)
      .set({ categoryId: decision.categoryId })
      .where(
        and(
          eq(schema.transactions.id, decision.transactionId),
          isNull(schema.transactions.categoryId),
        ),
      )
      .run();

    if (result.changes > 0) {
      applied++;
      // Create rule from the description
      createRuleFromCorrection(db, decision.description, decision.categoryId);
    }
  }

  return applied;
}

// --- AI categorization (calls the SDK) ---

export async function aiCategorizeUncategorized(db: Db): Promise<AiSuggestion[]> {
  if (!client) throw new Error('Anthropic API key not configured');

  // Get uncategorized transactions
  const uncategorized = db.select({
    id: schema.transactions.id,
    date: schema.transactions.date,
    description: schema.transactions.description,
    amountCents: schema.transactions.amountCents,
  })
    .from(schema.transactions)
    .where(isNull(schema.transactions.categoryId))
    .all();

  if (uncategorized.length === 0) return [];

  // Get categories
  const cats = db.select().from(schema.categories).all();
  const categoryNames = cats.map(c => c.name);
  const categoryMap = new Map<string, number>(
    cats.map(c => [c.name.toLowerCase(), c.id]),
  );

  // Build rule context
  const rules = loadRules(db);
  const ruleContext = rules
    .map(r => {
      const cat = cats.find(c => c.id === r.categoryId);
      return `${r.pattern} → ${cat?.name ?? '?'}`;
    })
    .join('\n');

  // Process in batches
  const allSuggestions: AiSuggestion[] = [];

  for (let i = 0; i < uncategorized.length; i += BATCH_SIZE) {
    const batch = uncategorized.slice(i, i + BATCH_SIZE);
    const { system, user } = buildPrompt(batch, categoryNames, ruleContext);

    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const response: any = await client.messages.create({
        model: 'claude-haiku-4-5-20251001',
        max_tokens: 4096,
        system,
        messages: [{ role: 'user', content: user }],
        output_config: {
          format: {
            type: 'json_schema',
            schema: {
              type: 'object',
              properties: {
                results: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: {
                      transactionId: { type: 'number' },
                      category: { type: ['string', 'null'] },
                    },
                    required: ['transactionId', 'category'],
                    additionalProperties: false,
                  },
                },
              },
              required: ['results'],
              additionalProperties: false,
            },
          },
        },
      } as any);

      // Extract JSON from the response
      const textBlock = response.content?.find((b: any) => b.type === 'text');
      if (!textBlock || textBlock.type !== 'text') {
        // No text in response — return nulls for this batch
        allSuggestions.push(...batch.map(tx => ({
          transactionId: tx.id,
          date: tx.date,
          description: tx.description,
          amountCents: tx.amountCents,
          suggestedCategoryId: null,
          suggestedCategoryName: null,
        })));
        continue;
      }

      const parsed = JSON.parse(textBlock.text);
      const suggestions = parseResponse(parsed, batch, categoryMap);
      allSuggestions.push(...suggestions);
    } catch (err) {
      // Partial batch failure — return nulls for this batch, keep previous results
      console.error(`AI categorization batch failed (offset ${i}):`, err);
      allSuggestions.push(...batch.map(tx => ({
        transactionId: tx.id,
        date: tx.date,
        description: tx.description,
        amountCents: tx.amountCents,
        suggestedCategoryId: null,
        suggestedCategoryName: null,
      })));
    }
  }

  return allSuggestions;
}
