import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { MonthSelector } from '@/components/MonthSelector';
import { PageLayout } from '@/components/PageLayout';
import { useMonths } from '@/hooks/useMonths';
import { useInlineReview } from '@/hooks/useInlineReview';
import { toast } from 'sonner';
import { formatEuro, formatMonth } from '@/lib/format';
import type { Category } from '@/lib/types';

interface Transaction {
  id: number;
  date: string;
  description: string;
  amountCents: number;
  currency: string;
  sourceAccount: string;
  categoryId: number | null;
}

function formatDayHeader(dateStr: string): string {
  const date = new Date(dateStr + 'T00:00:00');
  return date.toLocaleDateString('nl-NL', { weekday: 'long', day: 'numeric', month: 'long' });
}


export default function TransactionsPage() {
  useEffect(() => { document.title = 'Lumina — Transacties'; }, []);

  const [searchParams, setSearchParams] = useSearchParams();
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [showUncategorizedOnly, setShowUncategorizedOnly] = useState(searchParams.get('uncategorized') === 'true');
  const [editingId, setEditingId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const { months, selectedMonth, setSelectedMonth } = useMonths();
  const review = useInlineReview(showUncategorizedOnly);

  useEffect(() => {
    Promise.all([
      fetch('/api/transactions').then(r => { if (!r.ok) throw new Error(`${r.status}`); return r.json(); }),
      fetch('/api/categories').then(r => { if (!r.ok) throw new Error(`${r.status}`); return r.json(); }),
    ])
      .then(([txs, cats]) => {
        setTransactions(txs);
        setCategories(cats);
      })
      .catch(() => setError('Kan geen verbinding maken met de server'));
  }, []);

  const search = searchQuery.toLowerCase();
  const filtered = transactions.filter(t => {
    if (selectedMonth && !t.date.startsWith(selectedMonth)) return false;
    if (showUncategorizedOnly && t.categoryId !== null) return false;
    if (search && !t.description.toLowerCase().includes(search)) return false;
    return true;
  });

  const categoryMap = new Map(categories.map(c => [c.id, c]));

  async function bulkCategorize(ids: number[], categoryId: number) {
    try {
      const res = await fetch('/api/transactions/bulk-categorize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ transactionIds: ids, categoryId }),
      });
      if (!res.ok) throw new Error(`${res.status}`);
      const { updated } = await res.json();

      const idSet = new Set(ids);
      setTransactions(prev => prev.map(t => idSet.has(t.id) ? { ...t, categoryId } : t));
      toast.success(`${updated} transacties gecategoriseerd`);
    } catch {
      toast.error('Bulk categorisatie mislukt');
    }
  }

  async function assignCategory(txId: number, categoryId: number, description: string) {
    const rulePattern = description.toLowerCase();

    try {
      const res = await fetch(`/api/transactions/${txId}/category`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ categoryId, rulePattern, description }),
      });

      if (!res.ok) throw new Error(`${res.status}`);

      const data = await res.json();

      setTransactions(prev =>
        prev.map(t => t.id === txId ? { ...t, categoryId } : t)
      );
      setEditingId(null);

      const cat = categoryMap.get(categoryId);

      if (data.similar?.length > 0) {
        const similarIds = data.similar.map((s: { id: number }) => s.id);
        toast(`${data.similar.length} soortgelijke transacties gevonden`, {
          description: `Ook als "${cat?.name}" categoriseren?`,
          action: {
            label: 'Ja, pas aan',
            onClick: () => bulkCategorize(similarIds, categoryId),
          },
          duration: 8000,
        });
      } else {
        toast.success(`Gecategoriseerd als "${cat?.name}"`);
      }
    } catch {
      toast.error('Categorie toewijzen mislukt');
      setEditingId(null);
    }
  }

  const uncategorizedCount = transactions.filter(t => t.categoryId === null).length;

  // Group filtered transactions by day
  const dayGroups: { date: string; transactions: Transaction[] }[] = [];
  let lastDate = '';
  for (const tx of filtered) {
    if (tx.date !== lastDate) {
      dayGroups.push({ date: tx.date, transactions: [tx] });
      lastDate = tx.date;
    } else {
      dayGroups[dayGroups.length - 1].transactions.push(tx);
    }
  }

  return (
    <PageLayout
      title="Transacties"
      subtitle={selectedMonth ? formatMonth(selectedMonth) : undefined}
      actions={
        <div className="flex items-center gap-2">
          {selectedMonth && (
            <button
              onClick={() => setSelectedMonth('')}
              className="text-[11px] text-muted-foreground hover:text-foreground transition-colors"
            >
              Alle maanden
            </button>
          )}
          <MonthSelector months={months} selectedMonth={selectedMonth} onSelect={setSelectedMonth} />
        </div>
      }
    >
      <div className="flex items-center gap-2 mb-6">
        <label className="sr-only" htmlFor="transaction-search">Zoek transacties</label>
        <input
          id="transaction-search"
          type="text"
          placeholder="Zoek transacties..."
          value={searchQuery}
          onChange={e => setSearchQuery(e.target.value)}
          className="flex-1 input-base px-3 placeholder:text-muted-foreground/50"
        />
        {uncategorizedCount > 0 && !showUncategorizedOnly && (
          <span className="text-[13px] text-warning">{uncategorizedCount} ongecategoriseerd</span>
        )}
        {showUncategorizedOnly && review.suggestions.length > 0 && (
          <>
            <span className="text-sm text-muted-foreground">
              {review.categorizedCount}/{review.totalCount}
            </span>
            <Button variant="outline" size="sm" onClick={review.acceptAll}>
              Alles akkoord
            </Button>
          </>
        )}
        <Button
          variant={showUncategorizedOnly ? 'default' : 'outline'}
          size="sm"
          onClick={() => {
            const next = !showUncategorizedOnly;
            setShowUncategorizedOnly(next);
            if (next) {
              setSearchParams({ uncategorized: 'true' });
            } else {
              setSearchParams({});
            }
          }}
        >
          {showUncategorizedOnly ? 'Toon alle' : 'Alleen ongecategoriseerd'}
        </Button>
        <p className="text-[13px] text-muted-foreground shrink-0">
          {filtered.length} transacties
        </p>
      </div>

      {error ? (
        <p className="text-[13px] text-negative">{error}</p>
      ) : transactions.length === 0 ? (
        <Card className="p-6 border-dashed">
          <p className="text-[13px] font-medium mb-1">Nog geen transacties</p>
          <p className="text-[13px] text-muted-foreground mb-4">
            Importeer een CSV-bestand om je transacties te bekijken.
          </p>
          <Button asChild size="sm">
            <Link to="/import">Transacties importeren</Link>
          </Button>
        </Card>
      ) : showUncategorizedOnly && (review.loading || review.suggestions.length > 0 || review.error || review.allDone) ? (
        /* Inline review mode */
        <div>
          {review.loading ? (
            <p className="text-sm text-muted-foreground animate-pulse">
              Claude is transacties aan het categoriseren...
            </p>
          ) : review.error ? (
            <p className="text-sm text-negative">{review.error}</p>
          ) : review.allDone ? (
            <div className="flex flex-col items-center justify-center py-20 text-center">
              <div className="w-16 h-16 rounded-full bg-positive/10 flex items-center justify-center mb-4">
                <svg className="w-8 h-8 text-positive" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                </svg>
              </div>
              <p className="text-lg font-medium mb-1">Alle transacties zijn gecategoriseerd!</p>
              <p className="text-[13px] text-muted-foreground mb-6">Alle wijzigingen zijn opgeslagen.</p>
              <Button
                size="sm"
                onClick={() => {
                  setShowUncategorizedOnly(false);
                  setSearchParams({});
                }}
              >
                Terug naar alle transacties
              </Button>
            </div>
          ) : (
            <>
              <p className="text-[11px] text-muted-foreground/60 mb-4">
                <kbd className="px-1 py-0.5 rounded bg-muted text-[10px]">↑↓</kbd> navigeer
                {' '}<kbd className="px-1 py-0.5 rounded bg-muted text-[10px]">Enter</kbd> bevestig
              </p>
              <div className="space-y-2">
                {review.suggestions.map((s, i) => {
                  const catId = review.decisions.get(s.transactionId) ?? s.suggestedCategoryId;
                  const isUncategorized = !catId;
                  const isFocused = i === review.focusedIndex;

                  return (
                    <Card
                      id={`review-card-${s.transactionId}`}
                      key={s.transactionId}
                      className={`p-4 transition-all duration-150 ${
                        isUncategorized ? 'border-warning/30' : ''
                      } ${isFocused ? 'ring-1 ring-primary/50 bg-accent/20' : ''}`}
                      onClick={() => review.setFocusedIndex(i)}
                    >
                      <div className="flex items-start justify-between gap-4">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2 mb-1">
                            <p className="text-[11px] text-muted-foreground tabular-nums">{s.date}</p>
                            {isUncategorized && (
                              <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-warning/10 text-warning">
                                nieuw
                              </span>
                            )}
                          </div>
                          <p className="text-[13px] truncate">{s.description}</p>
                        </div>
                        <p className={`text-sm font-semibold tabular-nums shrink-0 ${
                          s.amountCents >= 0 ? 'text-positive' : ''
                        }`}>
                          {formatEuro(s.amountCents)}
                        </p>
                      </div>

                      <div className="flex items-center justify-between mt-3 gap-3">
                        <select
                          className="flex-1 input-base px-2"
                          value={catId ?? ''}
                          onChange={async e => {
                            if (e.target.value === '__new__') {
                              const name = prompt('Naam nieuwe categorie:');
                              if (!name?.trim()) return;
                              const newCat = await review.addCategory(name.trim());
                              if (newCat) review.setDecision(s.transactionId, newCat.id);
                              return;
                            }
                            const id = parseInt(e.target.value, 10);
                            if (id) review.setDecision(s.transactionId, id);
                          }}
                        >
                          <option value="" disabled>Kies categorie...</option>
                          {review.categories.map(c => (
                            <option key={c.id} value={c.id}>{c.name}</option>
                          ))}
                          <option value="__new__">+ Nieuwe categorie...</option>
                        </select>

                        {catId && (
                          <Button
                            variant="ghost"
                            size="sm"
                            className="text-[11px] text-positive hover:text-positive/80 hover:bg-positive/10 shrink-0"
                            onClick={() => review.confirmItem(s.transactionId, catId)}
                          >
                            Bevestig ↵
                          </Button>
                        )}
                      </div>
                    </Card>
                  );
                })}
              </div>
            </>
          )}
        </div>
      ) : (
        <div className="space-y-1">
          {dayGroups.map(group => {
            const dayTotal = group.transactions.reduce((sum, tx) => sum + tx.amountCents, 0);
            return (
              <div key={group.date}>
                <div className="sticky top-12 z-10 bg-background flex items-center justify-between py-2 px-1 mt-6 first:mt-0">
                  <div className="flex items-center gap-2">
                    <p className="text-sm font-semibold capitalize">{formatDayHeader(group.date)}</p>
                    <span className="text-[11px] text-muted-foreground">{group.transactions.length} transactie{group.transactions.length !== 1 ? 's' : ''}</span>
                  </div>
                  <p className={`text-[11px] tabular-nums font-medium ${dayTotal >= 0 ? 'text-positive' : 'text-negative'}`}>
                    {formatEuro(dayTotal)}
                  </p>
                </div>
                <div className="border border-border/30 rounded-lg overflow-hidden mb-1">
                  {group.transactions.map((tx, i) => (
                    <div
                      key={tx.id}
                      className={`flex flex-wrap sm:flex-nowrap items-center gap-3 px-3 py-2.5 hover:bg-accent/30 transition-colors ${
                        i < group.transactions.length - 1 ? 'border-b border-border/20' : ''
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <p className="text-[13px] truncate" title={tx.description}>{tx.description}</p>
                        <p className="text-[11px] text-muted-foreground capitalize">
                          {tx.sourceAccount.replace(/-/g, ' ')}
                        </p>
                      </div>
                      <div className="shrink-0 min-w-[100px] flex justify-end">
                        {editingId === tx.id ? (
                          <select
                            autoFocus
                            className="input-base px-2 py-1"
                            defaultValue=""
                            onChange={e => {
                              const catId = parseInt(e.target.value, 10);
                              if (catId) assignCategory(tx.id, catId, tx.description);
                            }}
                            onBlur={() => setEditingId(null)}
                          >
                            <option value="" disabled>Kies categorie...</option>
                            {categories.map(c => (
                              <option key={c.id} value={c.id}>{c.name}</option>
                            ))}
                          </select>
                        ) : (
                          <button onClick={() => setEditingId(tx.id)} className="focus-visible:ring-1 focus-visible:ring-ring rounded-md">
                            {tx.categoryId ? (
                              <span
                                className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[11px] font-medium"
                                style={{
                                  backgroundColor: categoryMap.get(tx.categoryId)?.color ? `color-mix(in oklch, ${categoryMap.get(tx.categoryId)!.color} 10%, transparent)` : undefined,
                                  color: categoryMap.get(tx.categoryId)?.color || undefined,
                                }}
                              >
                                <span
                                  className="w-1.5 h-1.5 rounded-full"
                                  style={{ backgroundColor: categoryMap.get(tx.categoryId)?.color || undefined }}
                                />
                                {categoryMap.get(tx.categoryId)?.name}
                              </span>
                            ) : (
                              <span className="text-muted-foreground/50 text-[11px]">+ categorie</span>
                            )}
                          </button>
                        )}
                      </div>
                      <p className={`text-sm font-semibold tabular-nums shrink-0 w-24 text-right ${
                        tx.amountCents >= 0 ? 'text-positive' : ''
                      }`}>
                        {formatEuro(tx.amountCents)}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </PageLayout>
  );
}
