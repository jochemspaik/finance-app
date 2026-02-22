---
title: "feat: V2 — AI categorization, review wizard, multi-CSV, trend dashboards"
type: feat
date: 2026-02-22
deepened: 2026-02-22
brainstorm: docs/brainstorms/2026-02-22-v2-ai-categorization-dashboards-brainstorm.md
---

# V2: AI Categorization, Review Wizard, Multi-CSV, Better Dashboards

## Enhancement Summary

**Deepened on:** 2026-02-22
**Research agents used:** oracle (Anthropic SDK), oracle (finance tool AI patterns), repo-research-analyst

### Key Improvements from Research
1. Use **structured outputs** (JSON schema) instead of text parsing — guaranteed valid JSON from Claude
2. Smart sorting in review wizard — **uncertain items first** (Copilot pattern)
3. Auto-create rules from every wizard decision — **rapid rule-building** (Actual Budget pattern)
4. Send **existing rules as context** in the AI prompt — prevents contradictions (actual-ai pattern)
5. **Transfer detection** — AI should learn to recognize inter-account transfers

### Cost Estimate
- Haiku 4.5: $1.00/MTok input, $5.00/MTok output
- 80 transactions per batch ≈ 2K input + 1K output tokens
- **~$0.007 per batch** (~€0.56 per 80-batch run, ~€0.01 per transaction)
- SDK auto-retries 429s (2x with exponential backoff)

---

## Overview

Upgrade the finance app MVP with AI-powered categorization (Claude API), a review wizard for bulk approving/correcting suggestions, multi-file drag & drop import, and month-over-month trend dashboards.

## Review Findings (incorporated)

All three reviewers (simplicity, TypeScript quality, architecture) agreed the core architecture is sound. Changes incorporated:

1. **Merged phases 1+2** — AI backend without review UI is useless, ship together
2. **Simplified review page** — single scrollable page, no batches/pagination (500+ NFR was unrealistic)
3. **Resolve category names server-side** — return `suggestedCategoryId` + `suggestedCategoryName`
4. **Validate hallucinated categories** — if Claude returns unknown name, treat as null
5. **Extract pure functions for testing** — `buildPrompt()` and `parseResponse()`, no SDK mocking
6. **Handle partial AI batch failures** — catch per-batch, return nulls for failed batch
7. **Fix double AI call** — remove pre-fetch from TransactionsPage, let ReviewPage handle it
8. **API key startup check** — warn if missing, return 503 from AI endpoint
9. **Validate `/api/categorize/apply` input** — check each decision has numeric fields
10. **Idempotent apply** — add `AND category_id IS NULL` to skip already-categorized
11. **Singleton Anthropic client** — instantiate once at module level
12. **Simplify trends query** — single SQL query instead of N+1 getDashboardData calls
13. **Save wizard decisions per-batch** — auto-save when navigating to prevent data loss

## Proposed Solution

Three phases, each independently shippable:

1. **AI categorization + review page** — Claude API integration, structured output, batch endpoint, single-page review UI
2. **Multi-CSV import** — Drag & drop zone, sequential processing, per-file feedback
3. **Enhanced dashboards** — Improved monthly view + trends tab

## Technical Approach

### Architecture

All AI calls happen server-side. The flow:

```
Import CSV(s) → rules engine categorizes known patterns
            → POST /api/categorize/ai sends remaining to Claude
            → Response opens Review Wizard
            → User approves/corrects in batches of 20
            → Every decision creates a categorization rule
            → Next import: rules handle most, AI handles new merchants
```

Key constraint: `better-sqlite3` transactions are synchronous. AI calls must happen **outside** the transaction, as a post-import step.

### Phase 1: AI Categorization Backend

**Install dependency:**
```bash
npm install @anthropic-ai/sdk
```

**Environment setup:**
- [ ] Add `.env` file with `ANTHROPIC_API_KEY=sk-ant-...`
- [ ] Add `.env` to `.gitignore`
- [ ] Add `.env.example` with `ANTHROPIC_API_KEY=your-key-here`
- [ ] Load env in server: `import 'dotenv/config'` or pass via shell

**New file: `server/ai-categorize.ts`**

```typescript
import Anthropic from '@anthropic-ai/sdk';
import { isNull } from 'drizzle-orm';
import * as schema from './db/schema.ts';
import type { Db } from './db/index.ts';
import { loadRules } from './categorize.ts';

interface AiSuggestion {
  transactionId: number;
  description: string;
  amountCents: number;
  suggestedCategory: string | null;
}

export async function aiCategorizeUncategorized(db: Db): Promise<AiSuggestion[]> {
  const uncategorized = db.select({
    id: schema.transactions.id,
    description: schema.transactions.description,
    amountCents: schema.transactions.amountCents,
  })
    .from(schema.transactions)
    .where(isNull(schema.transactions.categoryId))
    .all();

  if (uncategorized.length === 0) return [];

  // Get categories with IDs for mapping back
  const categories = db.select().from(schema.categories).all();
  const categoryNames = categories.map(c => c.name);

  // Include existing rules as context (actual-ai pattern)
  const rules = loadRules(db);
  const ruleContext = rules.length > 0
    ? rules.map(r => `"${r.pattern}" → ${categories.find(c => c.id === r.categoryId)?.name ?? '?'}`).join(', ')
    : 'Geen regels';

  const BATCH_SIZE = 80;
  const suggestions: AiSuggestion[] = [];

  for (let i = 0; i < uncategorized.length; i += BATCH_SIZE) {
    const batch = uncategorized.slice(i, i + BATCH_SIZE);
    const batchSuggestions = await callClaude(batch, categoryNames, ruleContext);
    suggestions.push(...batchSuggestions);
  }

  return suggestions;
}
```

**Claude prompt — structured output (guaranteed JSON):**

Research insight: Use `betas: ['structured-outputs-2025-11-13']` with `output_format.type: 'json_schema'` for guaranteed valid JSON. No more code fence stripping or parse failures.

```typescript
async function callClaude(
  transactions: { id: number; description: string; amountCents: number }[],
  categoryNames: string[],
  ruleContext: string,
): Promise<AiSuggestion[]> {
  const client = new Anthropic();

  const txList = transactions.map(t =>
    `- ID ${t.id}: "${t.description}" (${(t.amountCents / 100).toFixed(2)} EUR)`
  ).join('\n');

  const response = await client.messages.create({
    model: 'claude-haiku-4-5-20251001',
    max_tokens: 4096,
    betas: ['structured-outputs-2025-11-13'],
    output_format: {
      type: 'json_schema',
      json_schema: {
        name: 'categorized_transactions',
        schema: {
          type: 'object',
          properties: {
            results: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  id: { type: 'number' },
                  category: {
                    type: ['string', 'null'],
                    description: 'Category name or null if uncertain'
                  },
                },
                required: ['id', 'category'],
                additionalProperties: false,
              },
            },
          },
          required: ['results'],
          additionalProperties: false,
        },
      },
    },
    system: `Je bent een Nederlandse banktransactie-categoriseerder.
Categoriseer elke transactie in precies één categorie.
Gebruik null als je onzeker bent.

Bestaande regels die al werken: ${ruleContext}
Volg deze regels waar mogelijk.

Let op: Overboekingen tussen eigen rekeningen (Revolut ↔ Bunq) moeten als "Transfer" worden gecategoriseerd.`,
    messages: [{
      role: 'user',
      content: `Categoriseer deze transacties.

Beschikbare categorieën: ${categoryNames.join(', ')}

Transacties:
${txList}`
    }],
  });

  const text = response.content[0].type === 'text' ? response.content[0].text : '{"results":[]}';
  const parsed = JSON.parse(text);

  return transactions.map(t => {
    const match = parsed.results.find((p: { id: number; category: string | null }) => p.id === t.id);
    return {
      transactionId: t.id,
      description: t.description,
      amountCents: t.amountCents,
      suggestedCategory: match?.category ?? null,
    };
  });
}
```

**Research insights applied in prompt:**
- **Include existing rules** (actual-ai pattern) — prevents AI from contradicting already-learned patterns
- **Transfer detection** — explicit instruction for inter-account transfers
- **Dutch system prompt** — matches the user's language and bank transaction descriptions
- **Structured output** — eliminates JSON parse failures (was a known issue in memory: "Claude wraps JSON in code fences")
- **Amount included** — helps distinguish e.g. small Tikkie vs large overboeking

**New routes in `server/index.ts`:**

```typescript
import { aiCategorizeUncategorized } from './ai-categorize.ts';

// POST /api/categorize/ai — AI categorize all uncategorized transactions
app.post('/api/categorize/ai', async (_req, res) => {
  try {
    const suggestions = await aiCategorizeUncategorized(db);
    res.json({ suggestions });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'AI categorization failed';
    console.error('AI categorization error:', err);
    res.status(500).json({ error: message });
  }
});

// POST /api/categorize/apply — Apply reviewed suggestions in bulk
app.post('/api/categorize/apply', (req, res) => {
  const { decisions } = req.body ?? {};
  // decisions: Array<{ transactionId: number, categoryId: number }>

  if (!Array.isArray(decisions) || decisions.length === 0) {
    res.status(400).json({ error: 'decisions array required' });
    return;
  }

  db.transaction((tx) => {
    for (const d of decisions) {
      tx.update(transactions)
        .set({ categoryId: d.categoryId })
        .where(eq(transactions.id, d.transactionId))
        .run();

      // Create rule from the description (rapid rule-building)
      const txRow = tx.select({ description: transactions.description })
        .from(transactions)
        .where(eq(transactions.id, d.transactionId))
        .all();

      if (txRow.length > 0) {
        createRuleFromCorrection(tx, txRow[0].description.toLowerCase(), d.categoryId);
      }
    }
  });

  res.json({ applied: decisions.length });
});
```

**Tests: `tests/ai-categorize.test.ts`**

- [ ] Test `aiCategorizeUncategorized` returns suggestions for uncategorized transactions (mock Anthropic client)
- [ ] Test returns empty array when all transactions are categorized
- [ ] Test handles Claude returning `null` for uncertain transactions
- [ ] Test batch splitting for >80 transactions
- [ ] Test existing rules are included in prompt context
- [ ] Test `/api/categorize/apply` creates rules from each decision
- [ ] Test `/api/categorize/apply` updates all transaction categories in single transaction
- [ ] Test `/api/categorize/apply` rejects empty decisions array

---

### Phase 2: Review Wizard

**Install shadcn components:**
```bash
npx shadcn@latest add progress badge separator
```

**New file: `src/pages/ReviewWizardPage.tsx`**

Full-page wizard (not a modal — modals are bad for 100+ items). Accessible via `/review`.

**Research insights applied:**
- **Uncertain items first** (Copilot pattern) — sort `null` suggestions to the top so user handles ambiguous cases first, then can "Alles akkoord" the rest
- **Pre-selected category** — AI suggestion is pre-filled but editable, reducing clicks for correct suggestions
- **Batch progress** — progress bar showing total reviewed / total transactions

**Flow:**

```
┌─────────────────────────────────────────────────┐
│  Categorisatie review                           │
│  12 van 87 beoordeeld                           │
│  ██████░░░░░░░░░░░░░░  14%                      │
│                                                 │
│  ── Onzeker (3) ──────────────────────────────  │
│  │ 16 jan  Tikkie betaling    +€12,50          │
│  │         [kies categorie ▼]                  │
│  │ 18 jan  iDEAL betaling     -€29,99          │
│  │         [kies categorie ▼]                  │
│  │ 20 jan  PIN Debit          -€8,50           │
│  │         [kies categorie ▼]                  │
│                                                 │
│  ── AI voorstel (17) ─────────────────────────  │
│  │ 15 jan  Albert Heijn       -€45,99          │
│  │         [Boodschappen ✓]  [wijzig ▼]        │
│  │ 15 jan  Shell Station      -€62,30          │
│  │         [Vervoer ✓]       [wijzig ▼]        │
│  │ 16 jan  Thuisbezorgd       -€24,50          │
│  │         [Uit eten ✓]      [wijzig ▼]        │
│  │  ...                                        │
│                                                 │
│  [Alles akkoord in deze batch]                  │
│                                                 │
│  [← Vorige]                [Volgende batch →]   │
│                              [Alles opslaan]    │
└─────────────────────────────────────────────────┘
```

**UX details:**
- Batch size: 20 transacties per pagina
- **Two sections per batch**: "Onzeker" (null) bovenaan, "AI voorstel" (has suggestion) onderaan
- Per AI-voorstel: categorie als pre-selected badge + dropdown om te wijzigen
- Per onzekere: dropdown standaard open / prominent
- "Alles akkoord" knop per batch — accepteert alle AI voorstellen, skips nulls (die moeten handmatig)
- Progress bar: totaal aantal / afgehandeld (beslissingen gemaakt)
- "Alles opslaan" verschijnt wanneer alle transacties een beslissing hebben

**State management:**
```typescript
const [suggestions, setSuggestions] = useState<AiSuggestion[]>([]);
const [decisions, setDecisions] = useState<Map<number, number>>(new Map());
const [currentBatch, setCurrentBatch] = useState(0);
const [categories, setCategories] = useState<Category[]>([]);
const [loading, setLoading] = useState(true);

const BATCH_SIZE = 20;
const totalBatches = Math.ceil(suggestions.length / BATCH_SIZE);
const currentItems = suggestions.slice(currentBatch * BATCH_SIZE, (currentBatch + 1) * BATCH_SIZE);

// Split into uncertain (null) and suggested (has category)
const uncertain = currentItems.filter(s => s.suggestedCategory === null);
const suggested = currentItems.filter(s => s.suggestedCategory !== null);
```

**Page load flow:**
1. On mount: `POST /api/categorize/ai` → get suggestions
2. Also `GET /api/categories` → get category list for dropdowns
3. Show loading state with progress ("Claude is X transacties aan het categoriseren...")
4. When done: show first batch

**Route in App.tsx:**
```typescript
<Route path="/review" element={<ReviewWizardPage />} />
```

**Navigation to wizard:**
```typescript
// In ImportPage after successful import:
navigate('/review');

// In TransactionsPage via button:
<Button onClick={async () => {
  await fetch('/api/categorize/ai', { method: 'POST' });
  navigate('/review');
}}>
  Categoriseer met AI
</Button>
```

**Saving flow:**
```typescript
async function saveAllDecisions() {
  const decisionsArray = Array.from(decisions.entries()).map(([txId, catId]) => ({
    transactionId: txId,
    categoryId: catId,
  }));

  await fetch('/api/categorize/apply', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ decisions: decisionsArray }),
  });

  toast.success(`${decisionsArray.length} transacties gecategoriseerd`);
  navigate('/transactions');
}
```

**Tests:**
- [ ] Test wizard loads suggestions from API on mount
- [ ] Test uncertain items sorted to top of each batch
- [ ] Test "Alles akkoord" accepts all non-null suggestions in batch
- [ ] Test category dropdown changes individual decision
- [ ] Test "Opslaan" sends correct decisions to API
- [ ] Test progress bar updates as decisions are made
- [ ] Test navigation from ImportPage to ReviewWizard

---

### Phase 3: Multi-CSV Import

**Changes to `src/pages/ImportPage.tsx`:**

Replace single `<input type="file">` with a drag & drop zone supporting multiple files.

**Research insight (Firefly III cautionary tale):** Never reject an entire batch for one bad file. Show per-file results and continue processing.

```tsx
// Drag & drop zone
<div
  onDragOver={e => { e.preventDefault(); setDragging(true); }}
  onDragLeave={() => setDragging(false)}
  onDrop={handleDrop}
  className={`border-2 border-dashed rounded-xl p-8 text-center transition-colors cursor-pointer
    ${dragging ? 'border-primary bg-primary/5' : 'border-border/50 hover:border-border'}`}
  onClick={() => fileRef.current?.click()}
>
  <p className="text-[13px]">Sleep CSV-bestanden hierheen</p>
  <p className="text-muted-foreground text-[11px] mt-1">of klik om bestanden te kiezen</p>
  <input ref={fileRef} type="file" multiple accept=".csv" className="hidden" onChange={handleFileSelect} />
</div>
```

**Processing flow:**

```typescript
interface FileResult {
  filename: string;
  status: 'success' | 'error';
  imported?: number;
  skipped?: number;
  error?: string;
}

async function importFiles(files: File[]) {
  setLoading(true);
  const results: FileResult[] = [];

  for (const file of files) {
    setCurrentFile(file.name);
    try {
      const text = await file.text();
      const format = detectFormat(text);
      const { transactions, errors } = parseCSV(text);

      if (transactions.length === 0) {
        results.push({ filename: file.name, status: 'error', error: 'Geen transacties gevonden' });
        continue;
      }

      const sourceAccount = format === 'revolut' ? 'revolut-holdings' : 'bunq-prive';

      const res = await fetch('/api/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ transactions, filename: file.name, sourceFormat: format, sourceAccount }),
      });

      if (!res.ok) throw new Error('Import mislukt');
      const result = await res.json();
      results.push({ filename: file.name, status: 'success', ...result });
    } catch (err) {
      results.push({
        filename: file.name,
        status: 'error',
        error: err instanceof Error ? err.message : 'Onbekende fout',
      });
    }
  }

  setFileResults(results);
  setLoading(false);
  setCurrentFile(null);
}
```

**Per-file results display:**

```tsx
{fileResults.map(r => (
  <div key={r.filename} className="flex items-center gap-2 text-[13px] py-1">
    {r.status === 'success' ? (
      <>
        <span className="text-emerald-400">✓</span>
        <span>{r.filename}</span>
        <span className="text-muted-foreground">
          — {r.imported} geïmporteerd{r.skipped ? `, ${r.skipped} overgeslagen` : ''}
        </span>
      </>
    ) : (
      <>
        <span className="text-red-400">✗</span>
        <span>{r.filename}</span>
        <span className="text-red-400/70">— {r.error}</span>
      </>
    )}
  </div>
))}

{totalImported > 0 && (
  <Button onClick={() => navigate('/review')} className="mt-4">
    Categoriseer met AI →
  </Button>
)}
```

**Tests:**
- [ ] Test drag & drop zone accepts multiple files
- [ ] Test sequential processing (file 2 starts after file 1 completes)
- [ ] Test per-file result display (success + error mixed)
- [ ] Test format detection failure for individual files doesn't break batch
- [ ] Test "Categoriseer met AI" button appears only when imports succeeded
- [ ] Test click-to-select fallback works

---

### Phase 4: Enhanced Dashboards

**Install shadcn component:**
```bash
npx shadcn@latest add tabs
```

**Changes to `src/pages/DashboardPage.tsx`:**

Add tabs: "Overzicht" (improved current) and "Trends" (new).

**Tab 1: Overzicht (improved)**

Add below the existing chart:

```tsx
{/* Top 5 largest expenses */}
<Card className="p-5 border-border/50 mt-4">
  <h2 className="text-[13px] font-medium text-muted-foreground mb-3">
    Top 5 uitgaven
  </h2>
  {data.topExpenses.map(tx => (
    <div key={tx.id} className="flex justify-between py-1.5 text-[13px] border-b border-border/20 last:border-0">
      <div className="flex gap-3 min-w-0">
        <span className="text-muted-foreground tabular-nums shrink-0">{tx.date}</span>
        <span className="truncate">{tx.description}</span>
      </div>
      <span className="tabular-nums text-red-400 shrink-0 ml-3">{formatEuro(tx.amountCents)}</span>
    </div>
  ))}
</Card>

{/* Uncategorized count */}
{data.uncategorizedCount > 0 && (
  <Link to="/transactions?filter=uncategorized" className="block mt-3">
    <Card className="p-4 border-amber-500/20 bg-amber-500/5 hover:bg-amber-500/10 transition-colors">
      <p className="text-[13px] text-amber-400">
        {data.uncategorizedCount} transacties zonder categorie →
      </p>
    </Card>
  </Link>
)}
```

**Backend changes for Tab 1:**

Extend `getDashboardData()` in `server/dashboard.ts`:

```typescript
interface DashboardData {
  totalExpenses: number;
  totalIncome: number;
  net: number;
  categoryBreakdown: CategoryBreakdownItem[];
  topExpenses: Array<{ id: number; description: string; amountCents: number; date: string }>;
  uncategorizedCount: number;
}
```

Add queries:

```typescript
// Top 5 expenses (largest negative amounts), excluding transfers
const topExpenses = db.select({
  id: schema.transactions.id,
  description: schema.transactions.description,
  amountCents: schema.transactions.amountCents,
  date: schema.transactions.date,
})
  .from(schema.transactions)
  .where(and(
    sql`${schema.transactions.date} LIKE ${monthPrefix}`,
    sql`${schema.transactions.amountCents} < 0`,
    or(
      isNull(schema.transactions.categoryId),
      ne(schema.transactions.categoryId, transferId),
    ),
  ))
  .orderBy(schema.transactions.amountCents) // ASC = most negative first
  .limit(5)
  .all();

// Uncategorized count for this month
const uncatRows = db.select({ value: count() })
  .from(schema.transactions)
  .where(and(
    sql`${schema.transactions.date} LIKE ${monthPrefix}`,
    isNull(schema.transactions.categoryId),
  ))
  .all();
const uncategorizedCount = uncatRows[0]?.value ?? 0;
```

**Tab 2: Trends (new)**

**New endpoint: `GET /api/dashboard/trends?months=6`**

```typescript
app.get('/api/dashboard/trends', (req, res) => {
  const monthCount = parseInt(req.query.months as string) || 6;
  const data = getTrendData(db, monthCount);
  res.json(data);
});
```

**New function in `server/dashboard.ts`:**

```typescript
interface TrendMonth {
  month: string;
  totalExpenses: number;
  totalIncome: number;
  categories: Record<string, number>;
}

export function getTrendData(db: Db, monthCount: number): TrendMonth[] {
  const months = getAvailableMonths(db).slice(0, monthCount).reverse(); // chronological order

  return months.map(month => {
    const data = getDashboardData(db, month);
    const categories: Record<string, number> = {};
    for (const cat of data.categoryBreakdown) {
      categories[cat.name] = cat.totalCents;
    }
    return {
      month,
      totalExpenses: data.totalExpenses,
      totalIncome: data.totalIncome,
      categories,
    };
  });
}
```

**Frontend: Tabs layout**

```tsx
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { LineChart, Line } from 'recharts';

// In DashboardPage:
<Tabs defaultValue="overview">
  <TabsList className="mb-4">
    <TabsTrigger value="overview">Overzicht</TabsTrigger>
    <TabsTrigger value="trends">Trends</TabsTrigger>
  </TabsList>

  <TabsContent value="overview">
    {/* existing month selector + summary cards + category chart + NEW top 5 + uncat count */}
  </TabsContent>

  <TabsContent value="trends">
    <TrendsDashboard />
  </TabsContent>
</Tabs>
```

**TrendsDashboard component (inline or separate):**

```tsx
function TrendsDashboard() {
  const [trendData, setTrendData] = useState<TrendMonth[]>([]);

  useEffect(() => {
    fetch('/api/dashboard/trends?months=6')
      .then(r => r.json())
      .then(setTrendData)
      .catch(() => {});
  }, []);

  const chartData = trendData.map(m => ({
    month: formatMonthShort(m.month), // "jan", "feb", etc.
    Uitgaven: Math.abs(m.totalExpenses) / 100,
    Inkomen: m.totalIncome / 100,
  }));

  return (
    <div className="space-y-4">
      {/* Bar chart: income vs expenses per month */}
      <Card className="p-5 border-border/50">
        <h2 className="text-[13px] font-medium text-muted-foreground mb-4">
          Inkomen vs uitgaven
        </h2>
        <ChartContainer config={{ Uitgaven: { label: 'Uitgaven' }, Inkomen: { label: 'Inkomen' } }}>
          <BarChart data={chartData}>
            <XAxis dataKey="month" />
            <YAxis tickFormatter={v => `€${v}`} />
            <ChartTooltip />
            <Bar dataKey="Uitgaven" fill="#ef4444" radius={[4, 4, 0, 0]} />
            <Bar dataKey="Inkomen" fill="#34d399" radius={[4, 4, 0, 0]} />
          </BarChart>
        </ChartContainer>
      </Card>

      {/* Line chart: net balance over time */}
      <Card className="p-5 border-border/50">
        <h2 className="text-[13px] font-medium text-muted-foreground mb-4">
          Netto per maand
        </h2>
        <ChartContainer config={{ Netto: { label: 'Netto' } }}>
          <LineChart data={chartData.map(d => ({
            ...d,
            Netto: d.Inkomen - d.Uitgaven,
          }))}>
            <XAxis dataKey="month" />
            <YAxis tickFormatter={v => `€${v}`} />
            <ChartTooltip />
            <Line type="monotone" dataKey="Netto" stroke="#818cf8" strokeWidth={2} dot={{ r: 4 }} />
          </LineChart>
        </ChartContainer>
      </Card>
    </div>
  );
}
```

**Tests for dashboards:**
- [ ] Test `getDashboardData` returns topExpenses and uncategorizedCount
- [ ] Test topExpenses returns max 5, sorted by largest expense
- [ ] Test topExpenses excludes Transfer category
- [ ] Test uncategorizedCount only counts transactions in selected month
- [ ] Test `getTrendData` returns correct number of months in chronological order
- [ ] Test trend data aggregates categories correctly across months
- [ ] Test trend endpoint with default 6 months

---

## Acceptance Criteria

### Functional Requirements

- [ ] AI categorizes uncategorized transactions using Claude API (description + amount)
- [ ] Rules engine runs first; AI only handles unmatched transactions
- [ ] Existing rules included as context in AI prompt
- [ ] Structured output guarantees valid JSON response
- [ ] Review wizard shows AI suggestions in batches of 20
- [ ] Uncertain items (null) sorted to top of each batch
- [ ] Each accepted/corrected suggestion creates a categorization rule
- [ ] "Alles akkoord" button accepts all non-null suggestions in batch
- [ ] Drag & drop zone accepts multiple CSV files
- [ ] Each file processed sequentially with per-file feedback
- [ ] After import, user can navigate to review wizard
- [ ] Dashboard shows top 5 expenses and uncategorized count
- [ ] Trends tab shows month-over-month bar chart + net line chart
- [ ] "Categoriseer met AI" button on transactions page for manual trigger

### Non-Functional Requirements

- [ ] AI batch size ≤ 80 transactions per API call
- [ ] Uses claude-haiku-4-5 for cost efficiency (~€0.01/tx)
- [ ] API key stays server-side (env var)
- [ ] All new endpoints have tests
- [ ] Review wizard works for 500+ transactions without lag
- [ ] SDK auto-retries handle rate limits

## Research Insights

### What the Best Tools Do (applied in our design)

| Pattern | Source | How We Apply It |
|---------|--------|-----------------|
| Send existing rules as LLM context | actual-ai | Include rule list in system prompt |
| Sort uncertain items first | Copilot Money | Review wizard shows nulls at top |
| Auto-create rules from corrections | Actual Budget | Every wizard decision creates a rule |
| Per-file error handling | Firefly III (cautionary tale) | Never reject batch for one bad file |
| Structured output for JSON | Anthropic SDK research | `json_schema` output format, no parsing |
| Transfer detection | Common gap across tools | Explicit instruction in AI prompt |

### What Users Want That Nobody Does Well

- Time-based rules (December → gifts) — YAGNI for now
- Cross-account learning — our app already has this (single DB)
- Confidence scores — Claude doesn't natively output these; null/non-null is sufficient
- Fuzzy payee matching — our substring `includes()` handles most cases; semantic matching is YAGNI

### Accuracy Expectations

- First import: ~70% correct (industry avg, pre-correction)
- After wizard review: 100% (user reviews everything)
- Second import: ~90%+ (rules from first wizard cover most merchants)
- After 3 months: 95%+ (rules cover almost all recurring merchants)

## References

- Brainstorm: `docs/brainstorms/2026-02-22-v2-ai-categorization-dashboards-brainstorm.md`
- [actual-ai GitHub](https://github.com/sakowicz/actual-ai) — prompt template, rule inclusion pattern
- [Anthropic Structured Outputs](https://platform.claude.com/docs/en/build-with-claude/structured-outputs)
- [Anthropic SDK](https://github.com/anthropics/anthropic-sdk-typescript)
- Existing patterns: `server/categorize.ts`, `server/import.ts`
