import { useEffect, useState, useRef, useCallback } from 'react';
import { toast } from 'sonner';
import { extractCounterparty } from '@/lib/format';

export interface AiSuggestion {
  transactionId: number;
  date: string;
  description: string;
  amountCents: number;
  suggestedCategoryId: number | null;
  suggestedCategoryName: string | null;
}

export interface ReviewCategory {
  id: number;
  name: string;
  color: string | null;
}

export interface UseInlineReviewReturn {
  suggestions: AiSuggestion[];
  decisions: Map<number, number>;
  categories: ReviewCategory[];
  loading: boolean;
  error: string | null;
  focusedIndex: number;
  setFocusedIndex: (i: number) => void;
  dismissedIds: Set<number>;
  setDecision: (txId: number, catId: number) => void;
  confirmItem: (txId: number, catId: number) => void;
  acceptAll: () => void;
  addCategory: (name: string) => Promise<ReviewCategory | null>;
  categorizedCount: number;
  totalCount: number;
  allDone: boolean;
}

export function useInlineReview(enabled: boolean): UseInlineReviewReturn {
  const [suggestions, setSuggestions] = useState<AiSuggestion[]>([]);
  const [decisions, setDecisions] = useState<Map<number, number>>(new Map());
  const [categories, setCategories] = useState<ReviewCategory[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [focusedIndex, setFocusedIndex] = useState(0);
  const [dismissedIds, setDismissedIds] = useState<Set<number>>(new Set());
  const abortRef = useRef<AbortController | null>(null);
  const fetchedRef = useRef(false);

  // Fetch AI suggestions when enabled
  useEffect(() => {
    if (!enabled) {
      fetchedRef.current = false;
      return;
    }
    if (fetchedRef.current) return;
    fetchedRef.current = true;

    setLoading(true);
    setError(null);

    const controller = new AbortController();
    abortRef.current = controller;

    Promise.all([
      fetch('/api/categorize/ai', { method: 'POST', signal: controller.signal }).then(r => {
        if (!r.ok) throw new Error(r.status === 503 ? 'API key niet geconfigureerd' : `${r.status}`);
        return r.json();
      }),
      fetch('/api/categories', { signal: controller.signal }).then(r => {
        if (!r.ok) throw new Error(`${r.status}`);
        return r.json();
      }),
    ])
      .then(([{ suggestions: sugs }, cats]) => {
        setSuggestions(sugs);
        setCategories(cats);

        const initial = new Map<number, number>();
        for (const s of sugs) {
          if (s.suggestedCategoryId !== null) {
            initial.set(s.transactionId, s.suggestedCategoryId);
          }
        }
        setDecisions(initial);
      })
      .catch(err => {
        if (err.name !== 'AbortError') {
          setError(err.message || 'Kan AI categorisatie niet laden');
        }
      })
      .finally(() => setLoading(false));

    return () => controller.abort();
  }, [enabled]);

  // Sorted: uncategorized first, then by date
  const sortedSuggestions = useCallback(() => {
    return [...suggestions].sort((a, b) => {
      const aCatId = decisions.get(a.transactionId) ?? a.suggestedCategoryId;
      const bCatId = decisions.get(b.transactionId) ?? b.suggestedCategoryId;
      if (!aCatId && bCatId) return -1;
      if (aCatId && !bCatId) return 1;
      return a.date.localeCompare(b.date);
    });
  }, [suggestions, decisions])();

  const visibleSuggestions = sortedSuggestions.filter(s => !dismissedIds.has(s.transactionId));

  // Keyboard navigation
  useEffect(() => {
    if (!enabled || suggestions.length === 0) return;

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
  }, [enabled, focusedIndex, visibleSuggestions, decisions, suggestions.length]);

  // Scroll focused card into view
  useEffect(() => {
    if (!enabled) return;
    const item = visibleSuggestions[focusedIndex];
    if (!item) return;
    const el = document.getElementById(`review-card-${item.transactionId}`);
    el?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [enabled, focusedIndex, visibleSuggestions]);

  function setDecision(txId: number, categoryId: number) {
    setDecisions(prev => {
      const next = new Map(prev);
      next.set(txId, categoryId);
      return next;
    });
  }

  function confirmItem(txId: number, categoryId: number) {
    setDecision(txId, categoryId);
    setDismissedIds(prev => new Set(prev).add(txId));
    setFocusedIndex(prev => Math.min(prev, visibleSuggestions.length - 2));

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
          for (const s of similar) {
            setDecision(s.transactionId, categoryId);
            setDismissedIds(prev => new Set(prev).add(s.transactionId));
          }
          fetch('/api/transactions/bulk-categorize', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ transactionIds: similar.map(s => s.transactionId), categoryId }),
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

  async function addCategory(name: string): Promise<ReviewCategory | null> {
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
    const cat: ReviewCategory = await res.json();
    setCategories(prev => [...prev, cat]);
    toast.success(`Categorie "${cat.name}" toegevoegd`);
    return cat;
  }

  const categorizedCount = decisions.size;
  const totalCount = suggestions.length;
  const allDone = suggestions.length > 0 && visibleSuggestions.length === 0;

  return {
    suggestions: visibleSuggestions,
    decisions,
    categories,
    loading,
    error,
    focusedIndex,
    setFocusedIndex,
    dismissedIds,
    setDecision,
    confirmItem,
    acceptAll,
    addCategory,
    categorizedCount,
    totalCount,
    allDone,
  };
}
