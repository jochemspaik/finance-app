import { useEffect, useState } from 'react';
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
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [showUncategorizedOnly, setShowUncategorizedOnly] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);

  useEffect(() => {
    fetch('/api/transactions').then(r => r.json()).then(setTransactions);
    fetch('/api/categories').then(r => r.json()).then(setCategories);
  }, []);

  const filtered = showUncategorizedOnly
    ? transactions.filter(t => t.categoryId === null)
    : transactions;

  const categoryMap = new Map(categories.map(c => [c.id, c]));

  async function assignCategory(txId: number, categoryId: number, description: string) {
    const rulePattern = description.toLowerCase();

    await fetch(`/api/transactions/${txId}/category`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ categoryId, rulePattern }),
    });

    setTransactions(prev =>
      prev.map(t => t.id === txId ? { ...t, categoryId } : t)
    );
    setEditingId(null);

    const cat = categoryMap.get(categoryId);
    toast.success(`Gecategoriseerd als "${cat?.name}"`);
  }

  const uncategorizedCount = transactions.filter(t => t.categoryId === null).length;

  return (
    <div className="p-6">
      <div className="flex items-center justify-between mb-4">
        <h1 className="text-2xl font-bold">Transacties</h1>
        <div className="flex items-center gap-3">
          {uncategorizedCount > 0 && (
            <span className="text-sm text-muted-foreground">
              {uncategorizedCount} uncategorized
            </span>
          )}
          <Button
            variant={showUncategorizedOnly ? 'default' : 'outline'}
            size="sm"
            onClick={() => setShowUncategorizedOnly(!showUncategorizedOnly)}
          >
            {showUncategorizedOnly ? 'Toon alle' : 'Alleen uncategorized'}
          </Button>
        </div>
      </div>

      {transactions.length === 0 ? (
        <p className="text-muted-foreground">Geen transacties. Importeer eerst een CSV-bestand.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b text-left">
                <th className="py-2 pr-4 font-medium text-muted-foreground">Datum</th>
                <th className="py-2 pr-4 font-medium text-muted-foreground">Omschrijving</th>
                <th className="py-2 pr-4 font-medium text-muted-foreground text-right">Bedrag</th>
                <th className="py-2 pr-4 font-medium text-muted-foreground">Bron</th>
                <th className="py-2 font-medium text-muted-foreground">Categorie</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map(tx => (
                <tr key={tx.id} className="border-b hover:bg-accent/50 transition-colors">
                  <td className="py-2 pr-4 tabular-nums">{tx.date}</td>
                  <td className="py-2 pr-4 max-w-xs truncate">{tx.description}</td>
                  <td className={`py-2 pr-4 text-right tabular-nums ${
                    tx.amountCents >= 0 ? 'text-green-600' : ''
                  }`}>
                    {formatEuro(tx.amountCents)}
                  </td>
                  <td className="py-2 pr-4 text-muted-foreground">
                    {tx.sourceAccount === 'revolut-holdings' ? 'Revolut' : 'Bunq'}
                  </td>
                  <td className="py-2">
                    {editingId === tx.id ? (
                      <select
                        autoFocus
                        className="text-sm border rounded px-2 py-1 bg-background"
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
                            className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-xs font-medium"
                            style={{
                              backgroundColor: `${categoryMap.get(tx.categoryId)?.color}20`,
                              color: categoryMap.get(tx.categoryId)?.color || undefined,
                            }}
                          >
                            <span
                              className="w-2 h-2 rounded-full"
                              style={{ backgroundColor: categoryMap.get(tx.categoryId)?.color || undefined }}
                            />
                            {categoryMap.get(tx.categoryId)?.name}
                          </span>
                        ) : (
                          <span className="text-muted-foreground text-xs">—</span>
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
