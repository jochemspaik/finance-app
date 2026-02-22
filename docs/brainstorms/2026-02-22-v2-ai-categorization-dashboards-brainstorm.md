---
date: 2026-02-22
topic: v2-ai-categorization-dashboards
---

# V2: AI Categorization, Multi-CSV, Better Dashboards

## What We're Building

Three upgrades to the finance app MVP:

1. **AI-first categorization** — Claude categorizes all transactions at import time using the existing category list. Rules engine stays as fast-path; Claude handles everything rules miss. Users correct mistakes, which creates new rules (existing flow). A manual "Categoriseer alles" button on the transactions page handles late additions.

2. **Multi-file drag & drop import** — Drop multiple CSVs at once. Each file gets format-detected and imported independently. Progress feedback per file.

3. **Enhanced dashboards** — Improve the current monthly view + add month-over-month trend comparison (6-12 months bar chart).

## Key Decisions

### Categorization

- **AI-first + rules hybrid**: Rules engine runs first (fast, free). Claude API only called for transactions with no rule match.
- **API key via env var**: `ANTHROPIC_API_KEY` in `.env`, server-side calls only. Key never leaves the machine.
- **Batch categorization**: Send uncategorized transactions to Claude with description + amount (bedrag helpt bij onderscheid, bijv. kleine Tikkie vs grote overboeking). Claude returns JSON mapping of transaction descriptions → category names.
- **When**: Automatically after each import + manual "Categoriseer alles" button on transactions page.
- **Confidence**: If Claude can't confidently categorize, it returns `null` and the transaction stays uncategorized for manual review.
- **Review wizard flow**: Na AI categorisatie opent een wizard die alle voorstellen toont in batches (bijv. 10-20 per pagina). Per transactie: "Akkoord" of categorie wijzigen. Aan het eind: alles in één keer opslaan + regels aanmaken. Dit is de eerste-keer flow — bij volgende imports zijn de meeste al via regels gedekt.
- **Rule learning**: Elke geaccepteerde of gecorrigeerde categorisatie in de wizard creëert een regel. Zo bouw je snel een regelset op.

### Multi-CSV Import

- **Drag & drop zone** replaces single file input. Accept multiple `.csv` files.
- **Sequential processing**: Each file imported one at a time (simpler, avoids race conditions).
- **Per-file feedback**: Show imported/skipped/error count per file.
- **Auto-detect format per file**: Existing `detectFormat()` runs on each file independently.
- **AI categorization runs once** after all files are imported (not per file — saves API calls).

### Dashboards

- **Tab 1: Maandoverzicht** (improved current view)
  - Summary cards: Uitgaven, Inkomen, Netto (already exists)
  - Category breakdown bar chart (already exists)
  - Top 5 largest expenses list (new)
  - Uncategorized count with link to transactions page (new)

- **Tab 2: Trends** (new)
  - Grouped bar chart: expenses per category across 6-12 months
  - Line chart: total expenses + income over time
  - Month selector range instead of single month

### Research-Backed Patterns (from Monarch, Copilot, Actual Budget, Lunch Money)

- **Keyboard-first categorization** (Actual Budget pattern): Click on category → dropdown opens → type to filter → Enter to select. No separate edit mode needed.
- **Bulk categorization on transactions page**: Select multiple uncategorized transactions → assign same category at once.
- **Category colors in dropdown**: Show colored dot next to each category name (already partially done with badges).

## What We're NOT Building (YAGNI)

- Sankey diagrams (cool but complex — not needed now)
- Drag-and-drop dashboard widgets
- Net worth tracking
- Budget/spending limits per category
- Custom category creation UI (use seed or API for now)
- OFX/QFX import (CSV is enough for Revolut + Bunq)

## Open Questions

- Rate limiting: how many transactions per Claude API call? (Batch size — waarschijnlijk 50-100 per call)

## Next Steps

→ `/workflows:plan` for implementation details
