import { useEffect, useState, useCallback, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { toast } from 'sonner';
import { formatEuro, extractCounterparty } from '@/lib/format';

export { extractCounterparty } from '@/lib/format';

interface AiSuggestion {
  transactionId: number;
  date: string;
  description: string;
  amountCents: number;
  suggestedCategoryId: number | null;
  suggestedCategoryName: string | null;
}

interface Category {
  id: number;
  name: string;
  color: string | null;
}

// Cache suggestions in memory so navigating away doesn't lose state
let cachedSuggestions: AiSuggestion[] | null = null;
let cachedDecisions: Map<number, number> | null = null;

/** @internal test-only: reset module-level cache between tests */
export function _resetCache() {
  cachedSuggestions = null;
  cachedDecisions = null;
}

export default function ReviewPage() {
  useEffect(() => { document.title = 'Lumina — Categorisatie'; }, []);

  const navigate = useNavigate();
  const [suggestions, setSuggestions] = useState<AiSuggestion[]>(cachedSuggestions ?? []);
  const [decisions, setDecisions] = useState<Map<number, number>>(cachedDecisions ?? new Map());
  const [categories, setCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState(!cachedSuggestions);
  const [error, setError] = useState<string | null>(null);
  const [focusedIndex, setFocusedIndex] = useState(0);
  const [dismissedIds, setDismissedIds] = useState<Set<number>>(new Set());
  const containerRef = useRef<HTMLDivElement>(null);

  // Persist to module-level cache on every change
  useEffect(() => {
    if (suggestions.length > 0) cachedSuggestions = suggestions;
  }, [suggestions]);

  useEffect(() => {
    if (decisions.size > 0) cachedDecisions = decisions;
  }, [decisions]);

  useEffect(() => {
    // Invalidate stale cache (e.g. missing date field from older fetch)
    if (cachedSuggestions && cachedSuggestions.length > 0 && !cachedSuggestions[0].date) {
      cachedSuggestions = null;
      cachedDecisions = null;
    }

    // If we have cached suggestions, just fetch categories
    if (cachedSuggestions && cachedSuggestions.length > 0) {
      fetch('/api/categories')
        .then(r => { if (!r.ok) throw new Error(`${r.status}`); return r.json(); })
        .then(setCategories)
        .catch(err => setError(err.message));
      return;
    }

    Promise.all([
      fetch('/api/categorize/ai', { method: 'POST' }).then(r => {
        if (!r.ok) throw new Error(r.status === 503 ? 'API key niet geconfigureerd' : `${r.status}`);
        return r.json();
      }),
      fetch('/api/categories').then(r => {
        if (!r.ok) throw new Error(`${r.status}`);
        return r.json();
      }),
    ])
      .then(([{ suggestions: sugs }, cats]) => {
        setSuggestions(sugs);
        setCategories(cats);

        // Pre-populate decisions with AI suggestions
        const initial = new Map<number, number>();
        for (const s of sugs) {
          if (s.suggestedCategoryId !== null) {
            initial.set(s.transactionId, s.suggestedCategoryId);
          }
        }
        setDecisions(initial);
      })
      .catch(err => setError(err.message || 'Kan AI categorisatie niet laden'))
      .finally(() => setLoading(false));
  }, []);

  // Sort: uncategorized first, then by date
  const sortedSuggestions = useCallback(() => {
    return [...suggestions].sort((a, b) => {
      const aCatId = decisions.get(a.transactionId) ?? a.suggestedCategoryId;
      const bCatId = decisions.get(b.transactionId) ?? b.suggestedCategoryId;
      // Uncategorized first
      if (!aCatId && bCatId) return -1;
      if (aCatId && !bCatId) return 1;
      // Then by date
      return a.date.localeCompare(b.date);
    });
  }, [suggestions, decisions])();

  // Visible cards (not yet dismissed via animation)
  const visibleSuggestions = sortedSuggestions.filter(s => !dismissedIds.has(s.transactionId));

  // Keyboard navigation
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.target instanceof HTMLSelectElement || e.target instanceof HTMLInputElement) return;

      if (e.key === 'ArrowDown' || e.key === 'j') {
        e.preventDefault();
        setFocusedIndex(prev => Math.min(prev + 1, visibleSuggestions.length - 1));
      } else if (e.key === 'ArrowUp' || e.key === 'k') {
        e.preventDefault();
        setFocusedIndex(prev => Math.max(prev - 1, 0));
      } else if (e.key === 'Enter') {
        e.preventDefault();
        const item = visibleSuggestions[focusedIndex];
        if (!item) return;
        const catId = decisions.get(item.transactionId) ?? item.suggestedCategoryId;
        if (catId !== null) {
          confirmItem(item.transactionId, catId);
        }
      }
    }

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [focusedIndex, visibleSuggestions, decisions]);

  // Scroll focused card into view
  useEffect(() => {
    const item = visibleSuggestions[focusedIndex];
    if (!item) return;
    const el = document.getElementById(`review-card-${item.transactionId}`);
    el?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [focusedIndex, visibleSuggestions]);

  function setDecision(txId: number, categoryId: number) {
    setDecisions(prev => {
      const next = new Map(prev);
      next.set(txId, categoryId);
      return next;
    });
  }

  function confirmItem(txId: number, categoryId: number) {
    setDecision(txId, categoryId);
    // Trigger slide-out animation, then remove from visible list
    setDismissedIds(prev => new Set(prev).add(txId));
    // Move focus to next item
    setFocusedIndex(prev => Math.min(prev, visibleSuggestions.length - 2));

    // Save immediately to server
    const confirmed = suggestions.find(s => s.transactionId === txId);
    fetch(`/api/transactions/${txId}/category`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        categoryId,
        rulePattern: confirmed?.description?.toLowerCase() ?? '',
        description: confirmed?.description ?? '',
      }),
    }).catch(() => toast.error('Opslaan mislukt'));

    // Find similar visible transactions by counterparty
    if (!confirmed) return;

    const counterparty = extractCounterparty(confirmed.description);
    if (counterparty.length < 3) return;

    const similar = visibleSuggestions.filter(s =>
      s.transactionId !== txId && extractCounterparty(s.description) === counterparty
    );
    if (similar.length < 2) return;

    const categoryName = categories.find(c => c.id === categoryId)?.name ?? '?';

    toast(`${similar.length} andere ${counterparty.toUpperCase()} transacties gevonden`, {
      duration: 6000,
      action: {
        label: `Allemaal ${categoryName}`,
        onClick: () => {
          const similarIds = similar.map(s => s.transactionId);
          for (const s of similar) {
            setDecision(s.transactionId, categoryId);
            setDismissedIds(prev => new Set(prev).add(s.transactionId));
          }
          // Bulk save to server
          fetch('/api/transactions/bulk-categorize', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ transactionIds: similarIds, categoryId }),
          }).catch(() => toast.error('Bulk opslaan mislukt'));
          toast.success(`${similar.length} transacties als ${categoryName} bevestigd`);
        },
      },
      cancel: {
        label: 'Overslaan',
        onClick: () => {},
      },
    });
  }

  function acceptAll() {
    const updated = new Map(decisions);
    const dismissed = new Set(dismissedIds);
    const toSave: { transactionId: number; categoryId: number }[] = [];
    for (const s of suggestions) {
      if (s.suggestedCategoryId !== null) {
        updated.set(s.transactionId, s.suggestedCategoryId);
        dismissed.add(s.transactionId);
        toSave.push({ transactionId: s.transactionId, categoryId: s.suggestedCategoryId });
      }
    }
    setDecisions(updated);
    setDismissedIds(dismissed);

    // Save all to server immediately
    if (toSave.length > 0) {
      fetch('/api/categorize/apply', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          decisions: toSave.map(d => {
            const sug = suggestions.find(s => s.transactionId === d.transactionId);
            return { ...d, description: sug?.description ?? '' };
          }),
        }),
      })
        .then(r => {
          if (!r.ok) throw new Error(`${r.status}`);
          return r.json();
        })
        .then(({ applied }) => toast.success(`${applied} transacties gecategoriseerd`))
        .catch(() => toast.error('Opslaan mislukt'));
    }
  }

  async function addCategory(name: string) {
    const res = await fetch('/api/categories', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name }),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({ error: 'Mislukt' }));
      toast.error(err.error ?? 'Categorie toevoegen mislukt');
      return null;
    }
    const cat: Category = await res.json();
    setCategories(prev => [...prev, cat]);
    toast.success(`Categorie "${cat.name}" toegevoegd`);
    return cat;
  }

  function save() {
    // All confirmations are already saved to the server individually.
    // This just clears cache and navigates away.
    cachedSuggestions = null;
    cachedDecisions = null;
    navigate('/transactions');
  }

  const categorizedCount = decisions.size;
  const totalCount = suggestions.length;
  const allDismissed = suggestions.length > 0 && visibleSuggestions.length === 0;

  if (loading) {
    return (
      <div className="p-6 pt-8 max-w-2xl mx-auto">
        <h1 className="text-lg font-semibold tracking-tight mb-1">AI Categorisatie</h1>
        <p className="text-[13px] text-muted-foreground animate-pulse">
          Claude is transacties aan het categoriseren...
        </p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="p-6 pt-8 max-w-2xl mx-auto">
        <h1 className="text-lg font-semibold tracking-tight mb-1">AI Categorisatie</h1>
        <p className="text-[13px] text-red-400">{error}</p>
      </div>
    );
  }

  if (suggestions.length === 0) {
    return (
      <div className="p-6 pt-8 max-w-2xl mx-auto">
        <h1 className="text-lg font-semibold tracking-tight mb-1">AI Categorisatie</h1>
        <p className="text-[13px] text-muted-foreground">Geen ongecategoriseerde transacties gevonden.</p>
      </div>
    );
  }

  return (
    <div className="p-6 pt-8 max-w-2xl mx-auto">
      <div className="flex items-center justify-between mb-1">
        <h1 className="text-lg font-semibold tracking-tight">AI Categorisatie</h1>
        <div className="flex items-center gap-3">
          <span className="text-[13px] text-muted-foreground">
            {categorizedCount}/{totalCount}
          </span>
          <Button
            variant="outline"
            size="sm"
            className="rounded-lg text-[13px] h-7"
            onClick={acceptAll}
          >
            Alles akkoord
          </Button>
          <Button
            size="sm"
            className="rounded-lg text-[13px] h-7"
            onClick={save}
            disabled={categorizedCount === 0}
          >
            Klaar
          </Button>
        </div>
      </div>
      <p className="text-[13px] text-muted-foreground mb-2">
        Controleer de AI suggesties en pas aan waar nodig.
      </p>
      <p className="text-[11px] text-muted-foreground/60 mb-6">
        <kbd className="px-1 py-0.5 rounded bg-muted text-[10px]">↑↓</kbd> navigeer
        {' '}<kbd className="px-1 py-0.5 rounded bg-muted text-[10px]">Enter</kbd> bevestig
      </p>

      {allDismissed ? (
        <div className="flex flex-col items-center justify-center py-20 text-center">
          <div className="w-16 h-16 rounded-full bg-emerald-400/10 flex items-center justify-center mb-4">
            <svg className="w-8 h-8 text-emerald-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
            </svg>
          </div>
          <p className="text-lg font-medium mb-1">Alle transacties zijn gecategoriseerd!</p>
          <p className="text-[13px] text-muted-foreground mb-6">Alle wijzigingen zijn opgeslagen.</p>
          <Button
            size="sm"
            className="rounded-lg text-[13px] h-8"
            onClick={save}
          >
            Klaar
          </Button>
        </div>
      ) : (
        <div ref={containerRef} className="space-y-2">
          {visibleSuggestions.map((s, i) => {
            const catId = decisions.get(s.transactionId) ?? s.suggestedCategoryId;
            
            const isUncategorized = !catId;
            const isFocused = i === focusedIndex;

            return (
              <Card
                id={`review-card-${s.transactionId}`}
                key={s.transactionId}
                className={`p-4 transition-all duration-300 ${
                  isUncategorized ? 'border-amber-400/30' : 'border-border/50'
                } ${isFocused ? 'ring-1 ring-primary/50 bg-accent/20' : ''}`}
                onClick={() => setFocusedIndex(i)}
              >
                <div className="flex items-start justify-between gap-4">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 mb-1">
                      <p className="text-[11px] text-muted-foreground tabular-nums">{s.date}</p>
                      {isUncategorized && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-amber-400/10 text-amber-400">
                          nieuw
                        </span>
                      )}
                    </div>
                    <p className="text-[13px] truncate">{s.description}</p>
                  </div>
                  <p className={`text-sm font-semibold tabular-nums shrink-0 ${
                    s.amountCents >= 0 ? 'text-emerald-400' : ''
                  }`}>
                    {formatEuro(s.amountCents)}
                  </p>
                </div>

                <div className="flex items-center justify-between mt-3 gap-3">
                  <select
                    className="flex-1 text-[13px] border border-border/50 rounded-lg px-2 py-1.5 bg-card text-foreground"
                    value={catId ?? ''}
                    onChange={async e => {
                      if (e.target.value === '__new__') {
                        const name = prompt('Naam nieuwe categorie:');
                        if (!name?.trim()) return;
                        const newCat = await addCategory(name.trim());
                        if (newCat) setDecision(s.transactionId, newCat.id);
                        return;
                      }
                      const id = parseInt(e.target.value, 10);
                      if (id) setDecision(s.transactionId, id);
                    }}
                  >
                    <option value="" disabled>Kies categorie...</option>
                    {categories.map(c => (
                      <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                    <option value="__new__">+ Nieuwe categorie...</option>
                  </select>

                  {catId && (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="rounded-lg text-[11px] h-7 text-emerald-400 hover:text-emerald-300 hover:bg-emerald-400/10 shrink-0"
                      onClick={() => confirmItem(s.transactionId, catId)}
                    >
                      Bevestig ↵
                    </Button>
                  )}
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
