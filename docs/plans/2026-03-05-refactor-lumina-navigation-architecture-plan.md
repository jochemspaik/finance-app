---
title: "refactor: Lumina navigation architecture — merge pages, reduce nav"
type: refactor
date: 2026-03-05
---

# Lumina Navigation Architecture Refactor

## Overview

Lumina heeft 7 pagina's en 5 nav-items voor een app die 95% van de tijd op 1 scherm leeft. Dit plan reduceert de navigatie tot 3 primaire items door pagina's te mergen en flows inline te maken. Het resultaat: minder keuzes, snellere oriëntatie, minder code.

## Problem Statement

Uit de Distill-analyse:

- **5 nav items + button** voor een single-screen tool is visueel ruis
- **Analyse dupliceert Cockpit data** (Inkomen/Uitgaven/Netto verschijnt op beide)
- **Review is een aparte pagina-reis** (3 navigaties voor "wijs 5 categorieën toe")
- **MonthlyClose voelt als administratie** in plaats van reflectie
- **Goals heeft dezelfde nav-prominentie** als Cockpit terwijl het maandelijks 0-1x bezocht wordt

De kern: Lumina is een "open, kijk, voel rust, sluit" app. De navigatie-architectuur suggereert een complexe app met 7 gelijkwaardige schermen.

## Design Decisions (Confirmed)

| Vraag | Beslissing | Rationale |
|-------|-----------|-----------|
| Secondary menu icon | **Ellipsis** (`MoreHorizontal`) | Gear impliceert settings, niet navigatie |
| Analytics MonthSelector | **Volgt Cockpit maand** | Één state, geen extra selector |
| Review inline trigger | **Dedicated filter** | "Ongecategoriseerd" als dedicated filter op TransactionsPage |
| Post-import navigatie | **Cockpit** | User wil direct zien wat de impact is |
| Cockpit mobile scroll | **Accepteren** | Lazy loading charts mitigeert, hero blijft boven fold |

## Proposed Solution

### Nav: van 5 naar 3

| Nu | Straks | Wat er mee gebeurt |
|----|--------|-------------------|
| Cockpit | **Cockpit** | Blijft home. Analyse schuift erin (scroll-down). |
| Analyse | *(weg)* | Merged in Cockpit als scroll-down sectie. |
| Transacties | **Transacties** | Blijft. Review flow komt inline. |
| Doelen | *(weg uit nav)* | Bereikbaar via Cockpit goals-sectie of secondary menu. |
| Import/Sync | *(weg uit nav)* | Bereikbaar via secondary menu (ellipsis icon). |
| Review | *(weg)* | Inline op Transacties als uncategorized-modus. |
| Maandafsluiting | *(weg uit nav)* | Bereikbaar via MonthWrapUpCard CTA of secondary menu. |

**Resultaat nav:** `Cockpit` | `Transacties` | `[⋯]`

Het ellipsis icon opent een shadcn/ui `DropdownMenu` met: Doelen, Import/Sync, Maandafsluiting.

## Technical Approach

### Phase 0: Shared Hook Extraction

**Doel:** Dedupliceer de fetch-months pattern die in 4 pagina's identiek voorkomt.

**Wat er verandert:**

1. **`useMonths` hook** — Extraheert het patroon:
   ```ts
   // src/hooks/useMonths.ts
   export function useMonths(account?: string) {
     const [months, setMonths] = useState<string[]>([]);
     const [selectedMonth, setSelectedMonth] = useState('');
     const [loading, setLoading] = useState(true);
     // ... fetch /api/dashboard/months, auto-select first
     return { months, selectedMonth, setSelectedMonth, loading };
   }
   ```

2. **Refactor existing pages** — CockpitPage, DashboardPage, MonthlyClosePage, TransactionsPage gebruiken nu `useMonths()`.

**Files:**
- `src/hooks/useMonths.ts` — **nieuw**
- `src/pages/CockpitPage.tsx` — refactor naar useMonths
- `src/pages/DashboardPage.tsx` — refactor naar useMonths
- `src/pages/MonthlyClosePage.tsx` — refactor naar useMonths

### Phase 1: Analyse merge in Cockpit

**Doel:** Eén pagina, twee zones — hero boven de fold, analyse eronder.

**Wat er verandert:**

1. **`AnalyticsSection.tsx`** — Nieuw presentational component:
   - Categorie barchart (uit DashboardPage)
   - Trend chart: inkomen vs uitgaven (uit DashboardPage, trends tab)
   - Top 5 uitgaven (uit DashboardPage)
   - Tabs component (`Overzicht` | `Trends`) hergebruikt
   - Account filter (alleen als >1 account)
   - Volgt `selectedMonth` van CockpitPage (geen eigen MonthSelector)

2. **Lazy loading via `React.lazy` + `IntersectionObserver`:**
   ```tsx
   const AnalyticsSection = React.lazy(() => import('@/components/AnalyticsSection'));

   // In CockpitPage: render pas wanneer in viewport
   const [analyticsVisible, setAnalyticsVisible] = useState(false);
   // IntersectionObserver op sentinel div triggert setAnalyticsVisible(true)
   ```
   - Charts laden pas wanneer de analytics sectie in viewport scrollt
   - Data fetching (`/api/dashboard?month=X`, `/api/dashboard/trends`) pas bij `analyticsVisible === true`
   - Dit voorkomt 6 concurrent fetches bij page load (slechts 3: months, cockpit, goals)

3. **Recharts code-split** — `React.lazy` import voorkomt dat de 787KB Recharts bundle op initial load zit. Alleen geladen wanneer analytics in viewport komt.

4. **DashboardPage.tsx** → redirect component:
   ```tsx
   // Simpele redirect, geen apart bestand nodig
   <Route path="/dashboard" element={<Navigate to="/" replace />} />
   ```

**Files:**
- `src/components/AnalyticsSection.tsx` — **nieuw**: presentational component
- `src/pages/CockpitPage.tsx` — lazy AnalyticsSection + IntersectionObserver sentinel
- `src/pages/DashboardPage.tsx` — verwijderen
- `src/App.tsx` — `/dashboard` route → `<Navigate to="/" replace />`

### Phase 2: Review flow inline op Transacties

**Doel:** Geen aparte Review pagina meer. Uncategorized transacties krijgen inline AI-suggesties via een dedicated filter.

**Wat er verandert:**

1. **`useInlineReview` hook** — Encapsuleert alle review-logica:
   ```ts
   // src/hooks/useInlineReview.ts
   interface UseInlineReviewReturn {
     suggestions: AiSuggestion[];
     decisions: Map<number, number>;
     categories: Category[];
     loading: boolean;
     error: string | null;
     focusedIndex: number;
     setFocusedIndex: (i: number) => void;
     setDecision: (txId: number, catId: number) => void;
     confirmItem: (txId: number, catId: number) => void;
     acceptAll: () => void;
     addCategory: (name: string) => Promise<Category | null>;
     categorizedCount: number;
     totalCount: number;
     allDone: boolean;
   }

   export function useInlineReview(enabled: boolean): UseInlineReviewReturn
   ```
   - Hook is **inert** wanneer `enabled === false` (geen fetches, geen keyboard listeners)
   - AI fetch (`POST /api/categorize/ai`) start pas wanneer filter actief wordt
   - **Two-phase render:** transactielijst toont direct, AI suggesties vullen async in
   - Module-level cache (`cachedSuggestions`, `cachedDecisions`) verhuist naar `useRef` binnen de hook (geen module globals)
   - Keyboard navigatie (j/k/Enter) zit in de hook
   - Similar-transaction toast logica (extractCounterparty) zit in de hook

2. **TransactionsPage.tsx** — dedicated "Ongecategoriseerd" filter:
   - Nieuwe filter optie naast bestaande filters
   - Bij activering: `useInlineReview(true)` wordt actief
   - Per uncategorized transactie: pre-filled category dropdown + "Bevestig" button
   - "Alles akkoord" button in de filter bar
   - Keyboard hint (`↑↓` navigeer, `Enter` bevestig) zichtbaar in uncategorized mode
   - "Alle transacties gecategoriseerd!" completion state

3. **ReviewPage.tsx** → redirect:
   ```tsx
   <Route path="/review" element={<Navigate to="/transactions?uncategorized=true" replace />} />
   ```

4. **Links updaten:**
   - `CockpitPage.tsx` uncategorized warning: `/review` → `/transactions?uncategorized=true`
   - `MonthWrapUpCard.tsx`: link naar review → `/transactions?uncategorized=true`

**Files:**
- `src/hooks/useInlineReview.ts` — **nieuw**: review logica als hook
- `src/pages/TransactionsPage.tsx` — inline review mode toevoegen
- `src/pages/ReviewPage.tsx` — verwijderen
- `src/pages/CockpitPage.tsx` — review link updaten
- `src/components/MonthWrapUpCard.tsx` — review link updaten
- `src/App.tsx` — `/review` route → redirect

### Phase 3: Nav reduceren + secondary menu

**Doel:** Nav van 5 items naar 3 (Cockpit, Transacties, ellipsis).

**Wat er verandert:**

1. **App.tsx nav** — Verwijder Analyse, Doelen, Sync links. Voeg ellipsis icon toe (rechts in nav).

2. **Secondary menu** — shadcn/ui `DropdownMenu`:
   ```tsx
   <DropdownMenu>
     <DropdownMenuTrigger asChild>
       <Button variant="ghost" size="sm">
         <MoreHorizontal className="h-4 w-4" />
       </Button>
     </DropdownMenuTrigger>
     <DropdownMenuContent align="end">
       <DropdownMenuItem asChild><Link to="/goals">Doelen</Link></DropdownMenuItem>
       <DropdownMenuItem asChild><Link to="/import">Import / Sync</Link></DropdownMenuItem>
       <DropdownMenuItem asChild><Link to="/monthly-close">Maandafsluiting</Link></DropdownMenuItem>
     </DropdownMenuContent>
   </DropdownMenu>
   ```

3. **Routes blijven bestaan** — `/goals`, `/import`, `/monthly-close` zijn nog bereikbaar via URL en secondary menu. Alleen de primaire nav verandert.

4. **ImportPage post-import navigatie** — Na succesvolle import: `navigate('/')` i.p.v. huidige gedrag (naar Cockpit).

**Files:**
- `src/App.tsx` — nav herstructureren, DropdownMenu component
- `src/pages/ImportPage.tsx` — post-import navigate naar `/`

### Phase 4: MonthlyClose vereenvoudigen

**Doel:** Minder formulier, meer auto-fill, snellere flow.

**Wat er verandert:**

1. **Auto-fill standen** — Goal standen voorvullen met huidige `currentCents` (al aanwezig, maar explicieter tonen als "geen wijziging nodig" met muted styling).

2. **Budget voorvullen** — Fetch vorige maand's plan via `/api/monthly-plan?month=PREV` en gebruik dat budget als default. Fallback: huidige maand's `cockpitData.budget`.

3. **Notities optioneel** — Standaard collapsed met `<details>` of een expand-on-click pattern. Textarea verschijnt pas na klik op "Notities toevoegen".

4. **Samenvatting compacter** — De volledige inkomen/vaste lasten/variabel breakdown is redundant voor iemand die net van Cockpit komt. Compact tot: Inkomen, Uitgaven totaal, Over.

**Files:**
- `src/pages/MonthlyClosePage.tsx` — vereenvoudigen

### Phase 5: Font vervangen (optioneel, apart)

**Doel:** Inter (AI-tell #1) vervangen door een font met meer karakter.

**Opties:**
- **IBM Plex Sans** — Technisch, professioneel, niet-AI-geassocieerd
- **Geist** — Vercel's font, past bij de Linear/Arc aesthetic
- **DM Sans** — Geometrisch, warm, goed leesbaar

**Impact:** Alleen `src/index.css` (`--font-sans`) en `index.html` (font loading). Puur visueel, geen logica-impact.

**Aanbeveling:** Dit los trekken van de rest — font is een smaakkeuze die je in de browser wilt zien. Niet bundelen met de navigatie-refactor.

## Edge Cases & Redirects

Geidentificeerd door spec-flow analyse:

| Case | Oplossing |
|------|----------|
| Deep link `/dashboard` | `<Navigate to="/" replace />` |
| Deep link `/review` | `<Navigate to="/transactions?uncategorized=true" replace />` |
| Back-button na inline confirm | Geen probleem — user blijft op TransactionsPage |
| CockpitPage "Categoriseer" link | Update naar `/transactions?uncategorized=true` |
| MonthWrapUpCard review link | Update naar `/transactions?uncategorized=true` |
| Post-import navigatie | `navigate('/')` — naar Cockpit |
| `useInlineReview` wanneer 0 uncategorized | Hook returns empty state, geen AI fetch |
| Module-level cache migratie | `useRef` in hook vervangt module globals |

## Performance Budget

Geidentificeerd door performance analyse:

| Maatregel | Impact | Fase |
|-----------|--------|------|
| `React.lazy` voor AnalyticsSection (incl. Recharts) | 787KB uit critical path | Phase 1 |
| IntersectionObserver gate voor analytics fetches | 3 minder fetches bij page load | Phase 1 |
| Two-phase render voor inline review | Transacties tonen direct, AI vult async in | Phase 2 |
| `AbortController` op AI fetch bij filter switch | Voorkom stale responses | Phase 2 |

**CockpitPage fetch budget:**
- Initial load: 3 fetches (months, cockpit, goals)
- Na scroll naar analytics: +2 fetches (dashboard, trends)
- Totaal max: 5 (was 6 zonder deduplicatie via `useMonths`)

## Acceptance Criteria

### Functional

- [ ] Cockpit toont analyse-secties (barchart, trends, top 5) onder de fold
- [ ] Analytics sectie volgt geselecteerde Cockpit maand (geen eigen selector)
- [ ] DashboardPage route redirect naar `/`
- [ ] Uncategorized transacties zijn inline categoriseerbaar op TransactionsPage
- [ ] AI-suggesties laden automatisch bij dedicated "Ongecategoriseerd" filter
- [ ] Transacties tonen direct, AI suggesties vullen async in (two-phase)
- [ ] Keyboard navigatie (j/k/Enter) werkt in uncategorized mode
- [ ] Bulk-accept button beschikbaar voor alle AI-suggesties
- [ ] Similar-transaction toasts werken in inline mode
- [ ] ReviewPage route redirect naar `/transactions?uncategorized=true`
- [ ] Nav toont 3 items: Cockpit, Transacties, [⋯]
- [ ] Ellipsis menu bevat: Doelen, Import, Maandafsluiting (shadcn DropdownMenu)
- [ ] Alle bestaande routes blijven bereikbaar
- [ ] CockpitPage "Categoriseer" link wijst naar `/transactions?uncategorized=true`
- [ ] MonthWrapUpCard review link wijst naar `/transactions?uncategorized=true`
- [ ] Post-import navigeert naar Cockpit
- [ ] MonthlyClose goal-standen zijn voorgevuld
- [ ] MonthlyClose budget is voorgevuld met vorige maand
- [ ] MonthlyClose notities standaard collapsed

### Non-Functional

- [ ] Charts laden lazy via React.lazy + IntersectionObserver
- [ ] Recharts bundle (787KB) niet in initial chunk
- [ ] AI fetch gebruikt AbortController bij filter switch
- [ ] `useMonths` hook deduplicatie in alle pagina's
- [ ] Geen regressie in bestaande tests
- [ ] TypeScript compileert clean
- [ ] Docker build slaagt

## Execution Order

1. **Phase 0** (useMonths hook) — foundation, unblocks phase 1
2. **Phase 1** (Analyse merge) — grootste code impact, doe eerst
3. **Phase 2** (Review inline) — op zichzelf staand, kan parallel met 1
4. **Phase 3** (Nav reduce) — hangt af van 1+2 (pagina's moeten weg zijn)
5. **Phase 4** (MonthlyClose) — onafhankelijk, laagste prioriteit
6. **Phase 5** (Font) — apart, optioneel

Phases 1 en 2 zijn onafhankelijk en kunnen parallel ontwikkeld worden. Phase 3 wacht tot beide klaar zijn. Phase 0 is een quick win die als eerste kan.

## Test Strategy

| Scope | Aanpak |
|-------|--------|
| `useMonths` hook | Unit test: fetch mock, auto-select first month |
| `useInlineReview` hook | Unit test: AI fetch, decisions, confirmItem, acceptAll, keyboard |
| `AnalyticsSection` component | Snapshot/render test: tabs, chart rendering |
| CockpitPage integration | Bestaande tests uitbreiden: analytics sectie visible na scroll |
| TransactionsPage integration | Nieuw: uncategorized filter → inline review UI visible |
| Route redirects | E2E: `/dashboard` → `/`, `/review` → `/transactions?uncategorized=true` |

## Risk Analysis

| Risico | Impact | Mitigatie |
|--------|--------|-----------|
| CockpitPage wordt te lang/zwaar | Hoog | React.lazy + IntersectionObserver, hero blijft boven fold |
| TransactionsPage wordt te complex | Hoog | Alle review-logica in `useInlineReview` hook |
| 787KB Recharts op critical path | Hoog | React.lazy code-split, pas laden bij scroll |
| 6 concurrent fetches overloaden API | Medium | Gate achter IntersectionObserver, `useMonths` deduplicatie |
| Tests breken door verwijderde pagina's | Medium | Routes redirecten, test imports updaten |
| UX regressie (features moeilijker vindbaar) | Medium | DropdownMenu duidelijk labelen, routes behouden |
| Module-level cache race conditions | Medium | Verplaats naar useRef in hook, geen globals |
| Monthly close vergeten zonder nav-item | Laag | MonthWrapUpCard CTA op Cockpit + secondary menu |

## References

- Distill scan (eerder gesprek): nav analyse, pagina-overlap, copy-reductie
- Critique scan: "single-number experience" voor Cockpit
- CLAUDE.md design principles: "Scannable in 3 seconds", "Density over chrome"
- Deepening: spec-flow-analyzer, performance-oracle, architecture-strategist (2026-03-05)
