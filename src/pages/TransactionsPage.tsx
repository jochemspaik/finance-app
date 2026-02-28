import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { MonthSelector } from '@/components/MonthSelector';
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

  const navigate = useNavigate();
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [showUncategorizedOnly, setShowUncategorizedOnly] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [months, setMonths] = useState<string[]>([]);
  const [selectedMonth, setSelectedMonth] = useState('');

  useEffect(() => {
    fetch('/api/dashboard/months')
      .then(r => r.json())
      .then((m: string[]) => {
        setMonths(m);
        if (m.length > 0) setSelectedMonth(m[0]);
      })
      .catch(() => {});
  }, []);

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
    <div className="p-4 sm:p-6 pt-6 sm:pt-8">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-lg font-semibold tracking-tight">Transacties</h1>
          {selectedMonth && (
            <p className="text-[13px] text-muted-foreground capitalize">{formatMonth(selectedMonth)}</p>
          )}
        </div>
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
      </div>
      <div className="flex items-center gap-2 mb-6">
        <input
          type="text"
          placeholder="Zoek transacties..."
          value={searchQuery}
          onChange={e => setSearchQuery(e.target.value)}
          className="flex-1 text-[13px] border border-border/50 rounded-lg px-3 py-1.5 bg-card text-foreground placeholder:text-muted-foreground/50 focus:outline-none focus:ring-1 focus:ring-ring"
        />
        {uncategorizedCount > 0 && (
          <>
            <span className="text-[13px] text-amber-400">{uncategorizedCount} ongecategoriseerd</span>
            <Link to="/review" className="text-[13px] text-muted-foreground underline underline-offset-2 hover:text-foreground transition-colors">Categoriseer met AI</Link>
          </>
        )}
        <Button
          variant={showUncategorizedOnly ? 'default' : 'outline'}
          size="sm"
          className="rounded-lg text-[13px] h-7"
          onClick={() => setShowUncategorizedOnly(!showUncategorizedOnly)}
        >
          {showUncategorizedOnly ? 'Toon alle' : 'Alleen ongecategoriseerd'}
        </Button>
        <p className="text-[13px] text-muted-foreground shrink-0">
          {filtered.length} transacties
        </p>
      </div>

      {error ? (
        <p className="text-[13px] text-red-400">{error}</p>
      ) : transactions.length === 0 ? (
        <Card className="p-6 border-dashed border-border/50">
          <p className="text-[13px] font-medium mb-1">Nog geen transacties</p>
          <p className="text-[13px] text-muted-foreground mb-4">
            Importeer een CSV-bestand om je transacties te bekijken.
          </p>
          <Button asChild size="sm" className="rounded-lg text-[13px] h-7">
            <Link to="/import">Transacties importeren</Link>
          </Button>
        </Card>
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
                  <p className={`text-[12px] tabular-nums font-medium ${dayTotal >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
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
                            className="text-[13px] border border-border/50 rounded-lg px-2 py-1 bg-card text-foreground"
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
                          <button onClick={() => setEditingId(tx.id)}>
                            {tx.categoryId ? (
                              <span
                                className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[11px] font-medium"
                                style={{
                                  backgroundColor: `${categoryMap.get(tx.categoryId)?.color}18`,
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
                        tx.amountCents >= 0 ? 'text-emerald-400' : ''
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
    </div>
  );
}
