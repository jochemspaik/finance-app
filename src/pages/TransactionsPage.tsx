import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { toast } from 'sonner';
import { formatEuro } from '@/lib/format';

interface Transaction {
  id: number;
  date: string;
  description: string;
  amountCents: number;
  currency: string;
  sourceAccount: string;
  categoryId: number | null;
}

interface Category {
  id: number;
  name: string;
  color: string | null;
}

export default function TransactionsPage() {
  const navigate = useNavigate();
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [showUncategorizedOnly, setShowUncategorizedOnly] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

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

  const filtered = showUncategorizedOnly
    ? transactions.filter(t => t.categoryId === null)
    : transactions;

  const categoryMap = new Map(categories.map(c => [c.id, c]));

  async function assignCategory(txId: number, categoryId: number, description: string) {
    const rulePattern = description.toLowerCase();

    try {
      const res = await fetch(`/api/transactions/${txId}/category`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ categoryId, rulePattern }),
      });

      if (!res.ok) throw new Error(`${res.status}`);

      setTransactions(prev =>
        prev.map(t => t.id === txId ? { ...t, categoryId } : t)
      );
      setEditingId(null);

      const cat = categoryMap.get(categoryId);
      toast.success(`Gecategoriseerd als "${cat?.name}"`);
    } catch {
      toast.error('Categorie toewijzen mislukt');
      setEditingId(null);
    }
  }

  const uncategorizedCount = transactions.filter(t => t.categoryId === null).length;

  return (
    <div className="p-6 pt-8">
      <div className="flex items-center justify-between mb-1">
        <h1 className="text-lg font-semibold tracking-tight">Transacties</h1>
        <div className="flex items-center gap-3">
          {uncategorizedCount > 0 && (
            <span className="text-[13px] text-muted-foreground">
              {uncategorizedCount} uncategorized
            </span>
          )}
          {uncategorizedCount > 0 && (
            <Button
              variant="outline"
              size="sm"
              className="rounded-lg text-[13px] h-7"
              onClick={() => navigate('/review')}
            >
              Categoriseer met AI
            </Button>
          )}
          <Button
            variant={showUncategorizedOnly ? 'default' : 'outline'}
            size="sm"
            className="rounded-lg text-[13px] h-7"
            onClick={() => setShowUncategorizedOnly(!showUncategorizedOnly)}
          >
            {showUncategorizedOnly ? 'Toon alle' : 'Alleen uncategorized'}
          </Button>
        </div>
      </div>
      <p className="text-[13px] text-muted-foreground mb-6">
        {transactions.length} transacties{filtered.length !== transactions.length ? ` (${filtered.length} getoond)` : ''}
      </p>

      {error ? (
        <p className="text-[13px] text-red-400">{error}</p>
      ) : transactions.length === 0 ? (
        <p className="text-[13px] text-muted-foreground">Geen transacties. Importeer eerst een CSV-bestand.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-[13px]">
            <thead>
              <tr className="border-b border-border/50">
                <th className="py-2 pr-4 font-medium text-muted-foreground text-left text-[11px] uppercase tracking-wider">Datum</th>
                <th className="py-2 pr-4 font-medium text-muted-foreground text-left text-[11px] uppercase tracking-wider">Omschrijving</th>
                <th className="py-2 pr-4 font-medium text-muted-foreground text-right text-[11px] uppercase tracking-wider">Bedrag</th>
                <th className="py-2 pr-4 font-medium text-muted-foreground text-left text-[11px] uppercase tracking-wider">Bron</th>
                <th className="py-2 font-medium text-muted-foreground text-left text-[11px] uppercase tracking-wider">Categorie</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map(tx => (
                <tr key={tx.id} className="border-b border-border/30 hover:bg-accent/30 transition-colors">
                  <td className="py-2.5 pr-4 tabular-nums text-muted-foreground">{tx.date}</td>
                  <td className="py-2.5 pr-4 max-w-xs truncate">{tx.description}</td>
                  <td className={`py-2.5 pr-4 text-right tabular-nums ${
                    tx.amountCents >= 0 ? 'text-emerald-400' : ''
                  }`}>
                    {formatEuro(tx.amountCents)}
                  </td>
                  <td className="py-2.5 pr-4 text-muted-foreground">
                    {tx.sourceAccount === 'revolut-holdings' ? 'Revolut' : 'Bunq'}
                  </td>
                  <td className="py-2.5">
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
                      <button
                        className="text-left w-full"
                        onClick={() => setEditingId(tx.id)}
                      >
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
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
