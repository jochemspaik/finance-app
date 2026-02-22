import { useEffect, useState, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { toast } from 'sonner';
import { formatEuro } from '@/lib/format';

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

export default function ReviewPage() {
  const navigate = useNavigate();
  const [suggestions, setSuggestions] = useState<AiSuggestion[]>(cachedSuggestions ?? []);
  const [decisions, setDecisions] = useState<Map<number, number>>(cachedDecisions ?? new Map());
  const [categories, setCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState(!cachedSuggestions);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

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

  // Group suggestions by their resolved category name (sorted alphabetically)
  const categoryMap = new Map(categories.map(c => [c.id, c]));

  const grouped = useCallback(() => {
    const groups = new Map<string, AiSuggestion[]>();

    for (const s of suggestions) {
      const catId = decisions.get(s.transactionId) ?? s.suggestedCategoryId;
      const catName = catId ? (categoryMap.get(catId)?.name ?? 'Onbekend') : 'Niet gecategoriseerd';

      const group = groups.get(catName) ?? [];
      group.push(s);
      groups.set(catName, group);
    }

    // Sort: "Niet gecategoriseerd" first, then alphabetical
    const entries = [...groups.entries()].sort(([a], [b]) => {
      if (a === 'Niet gecategoriseerd') return -1;
      if (b === 'Niet gecategoriseerd') return 1;
      return a.localeCompare(b, 'nl');
    });

    return entries;
  }, [suggestions, decisions, categoryMap])();

  function acceptAll() {
    const updated = new Map(decisions);
    for (const s of suggestions) {
      if (s.suggestedCategoryId !== null) {
        updated.set(s.transactionId, s.suggestedCategoryId);
      }
    }
    setDecisions(updated);
    toast.success('Alle AI suggesties geaccepteerd');
  }

  function setDecision(txId: number, categoryId: number) {
    setDecisions(prev => {
      const next = new Map(prev);
      next.set(txId, categoryId);
      return next;
    });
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

  async function save() {
    const toApply = Array.from(decisions.entries()).map(([transactionId, categoryId]) => {
      const suggestion = suggestions.find(s => s.transactionId === transactionId);
      return {
        transactionId,
        categoryId,
        description: suggestion?.description ?? '',
      };
    });

    if (toApply.length === 0) {
      toast.error('Geen categoriseringen om op te slaan');
      return;
    }

    setSaving(true);
    try {
      const res = await fetch('/api/categorize/apply', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ decisions: toApply }),
      });

      if (!res.ok) throw new Error(`${res.status}`);

      const { applied } = await res.json();
      toast.success(`${applied} transacties gecategoriseerd`);

      // Clear cache after successful save
      cachedSuggestions = null;
      cachedDecisions = null;

      navigate('/transactions');
    } catch {
      toast.error('Opslaan mislukt');
    } finally {
      setSaving(false);
    }
  }

  const categorizedCount = decisions.size;
  const totalCount = suggestions.length;

  if (loading) {
    return (
      <div className="p-6 pt-8">
        <h1 className="text-lg font-semibold tracking-tight mb-1">AI Categorisatie</h1>
        <p className="text-[13px] text-muted-foreground animate-pulse">
          Claude is transacties aan het categoriseren...
        </p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="p-6 pt-8">
        <h1 className="text-lg font-semibold tracking-tight mb-1">AI Categorisatie</h1>
        <p className="text-[13px] text-red-400">{error}</p>
      </div>
    );
  }

  if (suggestions.length === 0) {
    return (
      <div className="p-6 pt-8">
        <h1 className="text-lg font-semibold tracking-tight mb-1">AI Categorisatie</h1>
        <p className="text-[13px] text-muted-foreground">Geen ongecategoriseerde transacties gevonden.</p>
      </div>
    );
  }

  return (
    <div className="p-6 pt-8">
      <div className="flex items-center justify-between mb-1">
        <h1 className="text-lg font-semibold tracking-tight">AI Categorisatie</h1>
        <div className="flex items-center gap-3">
          <span className="text-[13px] text-muted-foreground">
            {categorizedCount} van {totalCount} gecategoriseerd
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
            disabled={saving || categorizedCount === 0}
          >
            {saving ? 'Opslaan...' : 'Opslaan'}
          </Button>
        </div>
      </div>
      <p className="text-[13px] text-muted-foreground mb-6">
        Controleer de AI suggesties en pas aan waar nodig. Gegroepeerd per categorie.
      </p>

      {grouped.map(([categoryName, items]) => {
        const cat = categories.find(c => c.name === categoryName);
        const isUncategorized = categoryName === 'Niet gecategoriseerd';

        return (
          <div key={categoryName} className="mb-6">
            <div className="flex items-center gap-2 mb-2">
              {cat?.color && (
                <span
                  className="w-2.5 h-2.5 rounded-full"
                  style={{ backgroundColor: cat.color }}
                />
              )}
              <h2 className={`text-[13px] font-medium ${isUncategorized ? 'text-amber-400' : ''}`}>
                {categoryName}
              </h2>
              <span className="text-[11px] text-muted-foreground">({items.length})</span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-[13px]">
                <tbody>
                  {items.map(s => {
                    const selectedCatId = decisions.get(s.transactionId);

                    return (
                      <tr
                        key={s.transactionId}
                        className={`border-b border-border/20 transition-colors ${
                          isUncategorized && !selectedCatId ? 'bg-yellow-500/5' : 'hover:bg-accent/30'
                        }`}
                      >
                        <td className="py-2 pr-4 tabular-nums text-muted-foreground whitespace-nowrap w-24">
                          {s.date}
                        </td>
                        <td className="py-2 pr-4 max-w-xs truncate">{s.description}</td>
                        <td className={`py-2 pr-4 text-right tabular-nums whitespace-nowrap w-28 ${
                          s.amountCents >= 0 ? 'text-emerald-400' : ''
                        }`}>
                          {formatEuro(s.amountCents)}
                        </td>
                        <td className="py-2 w-48">
                          <select
                            className="text-[13px] border border-border/50 rounded-lg px-2 py-1 bg-card text-foreground w-full"
                            value={selectedCatId ?? ''}
                            onChange={async e => {
                              if (e.target.value === '__new__') {
                                const name = prompt('Naam nieuwe categorie:');
                                if (!name?.trim()) return;
                                const cat = await addCategory(name.trim());
                                if (cat) setDecision(s.transactionId, cat.id);
                                return;
                              }
                              const catId = parseInt(e.target.value, 10);
                              if (catId) setDecision(s.transactionId, catId);
                            }}
                          >
                            <option value="" disabled>Kies categorie...</option>
                            {categories.map(c => (
                              <option key={c.id} value={c.id}>{c.name}</option>
                            ))}
                            <option value="__new__">+ Nieuwe categorie...</option>
                          </select>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        );
      })}
    </div>
  );
}
