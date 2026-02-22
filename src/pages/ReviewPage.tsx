import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { toast } from 'sonner';
import { formatEuro } from '@/lib/format';

interface AiSuggestion {
  transactionId: number;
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

export default function ReviewPage() {
  const navigate = useNavigate();
  const [suggestions, setSuggestions] = useState<AiSuggestion[]>([]);
  const [decisions, setDecisions] = useState<Map<number, number>>(new Map());
  const [categories, setCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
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
        // Sort: uncertain (null) at top, then AI suggestions
        const sorted = [...sugs].sort((a: AiSuggestion, b: AiSuggestion) => {
          if (a.suggestedCategoryId === null && b.suggestedCategoryId !== null) return -1;
          if (a.suggestedCategoryId !== null && b.suggestedCategoryId === null) return 1;
          return 0;
        });
        setSuggestions(sorted);
        setCategories(cats);

        // Pre-populate decisions with AI suggestions
        const initial = new Map<number, number>();
        for (const s of sorted) {
          if (s.suggestedCategoryId !== null) {
            initial.set(s.transactionId, s.suggestedCategoryId);
          }
        }
        setDecisions(initial);
      })
      .catch(err => setError(err.message || 'Kan AI categorisatie niet laden'))
      .finally(() => setLoading(false));
  }, []);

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
        Controleer de AI suggesties en pas aan waar nodig.
      </p>

      <div className="overflow-x-auto">
        <table className="w-full text-[13px]">
          <thead>
            <tr className="border-b border-border/50">
              <th className="py-2 pr-4 font-medium text-muted-foreground text-left text-[11px] uppercase tracking-wider">Datum</th>
              <th className="py-2 pr-4 font-medium text-muted-foreground text-left text-[11px] uppercase tracking-wider">Omschrijving</th>
              <th className="py-2 pr-4 font-medium text-muted-foreground text-right text-[11px] uppercase tracking-wider">Bedrag</th>
              <th className="py-2 font-medium text-muted-foreground text-left text-[11px] uppercase tracking-wider">Categorie</th>
            </tr>
          </thead>
          <tbody>
            {suggestions.map(s => {
              const selectedCatId = decisions.get(s.transactionId);
              const isUncertain = s.suggestedCategoryId === null && !selectedCatId;

              return (
                <tr
                  key={s.transactionId}
                  className={`border-b border-border/30 transition-colors ${
                    isUncertain ? 'bg-yellow-500/5' : 'hover:bg-accent/30'
                  }`}
                >
                  <td className="py-2.5 pr-4 tabular-nums text-muted-foreground whitespace-nowrap">
                    {/* We don't have the date in suggestions, show description context */}
                  </td>
                  <td className="py-2.5 pr-4 max-w-xs truncate">{s.description}</td>
                  <td className={`py-2.5 pr-4 text-right tabular-nums ${
                    s.amountCents >= 0 ? 'text-emerald-400' : ''
                  }`}>
                    {formatEuro(s.amountCents)}
                  </td>
                  <td className="py-2.5">
                    <select
                      className="text-[13px] border border-border/50 rounded-lg px-2 py-1 bg-card text-foreground w-full max-w-[200px]"
                      value={selectedCatId ?? ''}
                      onChange={e => {
                        const catId = parseInt(e.target.value, 10);
                        if (catId) setDecision(s.transactionId, catId);
                      }}
                    >
                      <option value="" disabled>Kies categorie...</option>
                      {categories.map(c => (
                        <option key={c.id} value={c.id}>{c.name}</option>
                      ))}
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
}
