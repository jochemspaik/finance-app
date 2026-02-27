import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { MonthSelector } from '@/components/MonthSelector';
import { toast } from 'sonner';
import { formatEuro, formatEuroCompact, formatMonth } from '@/lib/format';
import type { Goal, CockpitData, Category } from '@/lib/types';

function debtPayoffDate(currentCents: number, monthlyPaymentCents: number): string {
  if (!monthlyPaymentCents || monthlyPaymentCents <= 0) return 'onbekend';
  const monthsRemaining = Math.ceil(currentCents / monthlyPaymentCents);
  const now = new Date();
  const target = new Date(now.getFullYear(), now.getMonth() + monthsRemaining);
  return target.toLocaleDateString('nl-NL', { month: 'long', year: 'numeric' });
}

function progressBarColor(remaining: number, budget: number): string {
  if (budget <= 0) return '#f87171';
  const pct = remaining / budget;
  if (pct > 0.20) return '#34d399';
  if (pct >= 0.05) return '#facc15';
  return '#f87171';
}

function goalIcon(goal: Goal): string {
  if (goal.icon) return goal.icon;
  switch (goal.type) {
    case 'buffer': return '\u{1F3E6}';
    case 'debt': return '\u{1F393}';
    case 'pension': return '\u{1F474}';
    case 'investment': return '\u20BF';
    case 'saving': return '\u{1F476}';
    default: return '\u{1F3AF}';
  }
}

function greeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'Goedemorgen.';
  if (hour < 18) return 'Goedemiddag.';
  return 'Goedenavond.';
}

export default function CockpitPage() {
  const [months, setMonths] = useState<string[]>([]);
  const [selectedMonth, setSelectedMonth] = useState<string>('');
  const [data, setData] = useState<CockpitData | null>(null);
  const [goals, setGoals] = useState<Goal[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [showCategories, setShowCategories] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [monthsLoaded, setMonthsLoaded] = useState(false);
  const [lastImport, setLastImport] = useState<string | null>(null);
  const [lastSync, setLastSync] = useState<string | null>(null);

  useEffect(() => {
    fetch('/api/imports')
      .then(r => r.json())
      .then((rows: { importedAt: string }[]) => {
        if (rows.length > 0) setLastImport(rows[0].importedAt);
      })
      .catch(() => {});
    fetch('/api/sync/last')
      .then(r => r.json())
      .then((log: { status: string; createdAt: string } | null) => {
        if (log && log.status === 'success') setLastSync(log.createdAt);
      })
      .catch(() => {});
    fetch('/api/dashboard/months')
      .then(r => {
        if (!r.ok) throw new Error(`${r.status}`);
        return r.json();
      })
      .then((m: string[]) => {
        setMonths(m);
        setMonthsLoaded(true);
        if (m.length > 0) setSelectedMonth(m[0]);
      })
      .catch(() => setError('Kan geen verbinding maken met de server'));
  }, []);

  useEffect(() => {
    fetch('/api/goals')
      .then(r => {
        if (!r.ok) throw new Error(`${r.status}`);
        return r.json();
      })
      .then(setGoals)
      .catch(() => {});
    fetch('/api/categories')
      .then(r => r.json())
      .then(setCategories)
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!selectedMonth) return;
    fetch(`/api/cockpit?month=${selectedMonth}`)
      .then(r => {
        if (!r.ok) throw new Error(`${r.status}`);
        return r.json();
      })
      .then(setData)
      .catch(() => setError('Cockpit data laden mislukt'));
  }, [selectedMonth]);

  // Exclude special categories from the fixed/variable toggle list
  const EXCLUDED_CATEGORIES = ['Transfer', 'Inkomen', 'Sparen/Beleggen'];
  const toggleableCategories = categories
    .filter(c => !EXCLUDED_CATEGORIES.includes(c.name))
    .sort((a, b) => a.name.localeCompare(b.name));

  async function toggleFixed(cat: Category) {
    const newVal = cat.isFixed === 1 ? 0 : 1;
    try {
      const res = await fetch(`/api/categories/${cat.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isFixed: newVal }),
      });
      if (!res.ok) throw new Error(`${res.status}`);
      setCategories(prev => prev.map(c => c.id === cat.id ? { ...c, isFixed: newVal } : c));
      // Refresh cockpit data to recalculate
      if (selectedMonth) {
        const r = await fetch(`/api/cockpit?month=${selectedMonth}`);
        if (r.ok) setData(await r.json());
      }
    } catch {
      toast.error('Categorie bijwerken mislukt');
    }
  }

  return (
    <div className="p-4 sm:p-6 pt-6 sm:pt-8">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-lg font-semibold tracking-tight">{greeting()}</h1>
          {selectedMonth && (
            <p className="text-[13px] text-muted-foreground capitalize">{formatMonth(selectedMonth)}</p>
          )}
        </div>
        <MonthSelector months={months} selectedMonth={selectedMonth} onSelect={setSelectedMonth} />
      </div>

      {error ? (
        <p className="text-[13px] text-red-400">{error}</p>
      ) : !data ? (
        monthsLoaded && months.length === 0 ? (
          <Card className="p-6 border-dashed border-border/50">
            <p className="text-[13px] font-medium mb-1">Welkom bij Finance</p>
            <p className="text-[13px] text-muted-foreground mb-4">
              Importeer je eerste banktransacties om je cockpit te vullen.
            </p>
            <Button asChild size="sm" className="rounded-lg text-[13px] h-7">
              <Link to="/import">Transacties importeren</Link>
            </Button>
          </Card>
        ) : (
          <p className="text-[13px] text-muted-foreground">Laden...</p>
        )
      ) : (
        <div className="space-y-6">
          {/* Hero: Nog te besteden / Budget overschreden */}
          <Card className="p-6 border-border/50">
            <p className="text-[11px] uppercase tracking-wider text-muted-foreground mb-1">
              {data.remaining < 0 ? 'Budget overschreden' : 'Nog te besteden'}
            </p>
            <p className={`text-3xl font-bold tabular-nums font-serif ${data.remaining < 0 ? 'text-red-400' : ''}`}>
              {data.remaining < 0 ? formatEuro(Math.abs(data.remaining)) : formatEuro(data.remaining)}
            </p>
            <p className="text-[11px] text-muted-foreground mt-0.5">
              veilig te besteden deze maand
            </p>
            <div className="mt-3 h-2 rounded-full bg-muted overflow-hidden" data-testid="budget-progress">
              <div
                data-testid="budget-progress-fill"
                className="h-full rounded-full transition-all"
                style={{
                  width: `${Math.max(0, Math.min(100, ((data.budget - data.remaining) / data.budget) * 100))}%`,
                  backgroundColor: progressBarColor(data.remaining, data.budget),
                }}
              />
            </div>
            <p className="text-[11px] text-muted-foreground mt-1.5">
              van {formatEuro(data.budget)} variabel budget
            </p>
          </Card>

          {/* Breakdown */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <p className="text-[13px] text-muted-foreground">Inkomen</p>
              <p className="text-[13px] font-medium tabular-nums font-serif text-emerald-400">
                {formatEuro(data.income)}
              </p>
            </div>
            <div className="flex items-center justify-between">
              <p className="text-[13px] text-muted-foreground">Vaste lasten</p>
              <p className="text-[13px] font-medium tabular-nums font-serif text-red-400">
                {formatEuro(data.fixedExpenses)}
              </p>
            </div>
            <div className="flex items-center justify-between">
              <p className="text-[13px] text-muted-foreground">Variabel</p>
              <p className="text-[13px] font-medium tabular-nums font-serif text-red-400">
                {formatEuro(data.variableExpenses)}
              </p>
            </div>
          </div>

          {/* Category toggle */}
          <div>
            <button
              onClick={() => setShowCategories(!showCategories)}
              className="text-[11px] text-muted-foreground hover:text-foreground transition-colors"
            >
              {showCategories ? 'Verberg' : 'Categorieën instellen'} {showCategories ? '▲' : '▼'}
            </button>
            {showCategories && (
              <Card className="mt-2 p-4 border-border/50">
                <p className="text-[11px] text-muted-foreground mb-3">
                  Markeer categorieën als vast of variabel. Vaste lasten worden apart berekend.
                </p>
                <div className="space-y-1.5">
                  {toggleableCategories.map(cat => (
                    <div key={cat.id} className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <div className="w-2 h-2 rounded-full" style={{ backgroundColor: cat.color || '#9ca3af' }} />
                        <p className="text-[13px]">{cat.name}</p>
                      </div>
                      <button
                        onClick={() => toggleFixed(cat)}
                        className={`text-[11px] px-2 py-0.5 rounded-full transition-colors ${
                          cat.isFixed === 1
                            ? 'bg-blue-400/20 text-blue-400'
                            : 'bg-muted text-muted-foreground hover:text-foreground'
                        }`}
                      >
                        {cat.isFixed === 1 ? 'Vast' : 'Variabel'}
                      </button>
                    </div>
                  ))}
                </div>
              </Card>
            )}
          </div>

          {/* Uncategorized warning */}
          {data.uncategorizedCount > 0 && (
            <Card className="p-4 border-border/50 border-amber-400/30">
              <div className="flex items-center justify-between">
                <p className="text-[13px] text-amber-400">
                  {data.uncategorizedCount} ongecategoriseerde transactie{data.uncategorizedCount !== 1 ? 's' : ''}
                </p>
                <Link
                  to="/review"
                  className="text-[13px] text-amber-400 hover:text-amber-300 font-medium"
                >
                  Categoriseer
                </Link>
              </div>
            </Card>
          )}

          {/* Goals */}
          {goals.length > 0 && (
            <div>
              <div className="flex items-center gap-3 mb-4">
                <p className="text-[13px] font-medium text-muted-foreground">Doelen</p>
                <div className="flex-1 h-px bg-border/50" />
              </div>
              <div className="space-y-4">
                {goals.map(goal => (
                  <GoalCard key={goal.id} goal={goal} />
                ))}
              </div>
            </div>
          )}

          {/* Month close CTA */}
          <Card className="p-4 border-border/50 flex items-center justify-between">
            <div>
              <p className="text-[13px] font-medium">Klaar met deze maand?</p>
              {(lastSync || lastImport) && (
                <p className="text-[11px] text-muted-foreground">
                  {lastSync
                    ? `Laatste sync: ${new Date(lastSync).toLocaleDateString('nl-NL', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })}`
                    : `Laatste import: ${new Date(lastImport!).toLocaleDateString('nl-NL', { day: 'numeric', month: 'long' })}`
                  }
                </p>
              )}
            </div>
            <Button asChild size="sm" className="rounded-lg text-[13px] h-7">
              <Link to="/close">Maandafsluiting</Link>
            </Button>
          </Card>
        </div>
      )}
    </div>
  );
}

function GoalCard({ goal }: { goal: Goal }) {
  const icon = goalIcon(goal);

  switch (goal.type) {
    case 'buffer':
    case 'saving': {
      if (goal.targetCents) {
        // Buffer/saving with target: progress bar + percentage
        const pct = Math.round((goal.currentCents / goal.targetCents) * 100);
        return (
          <div>
            <div className="flex items-center justify-between mb-1">
              <p className="text-[13px]">
                <span className="mr-1.5">{icon}</span>
                {goal.name}
              </p>
              <p className="text-[13px] tabular-nums text-muted-foreground">
                {formatEuroCompact(goal.currentCents)} / {formatEuroCompact(goal.targetCents)}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <div className="flex-1 h-1.5 rounded-full bg-muted overflow-hidden">
                <div
                  className="h-full rounded-full bg-emerald-400 transition-all"
                  style={{ width: `${Math.min(100, pct)}%` }}
                />
              </div>
              <p className="text-[11px] tabular-nums text-muted-foreground">{pct}%</p>
            </div>
          </div>
        );
      }
      // Saving without target: show monthly contribution
      return (
        <div>
          <div className="flex items-center justify-between">
            <p className="text-[13px]">
              <span className="mr-1.5">{icon}</span>
              {goal.name}
            </p>
            <p className="text-[13px] tabular-nums text-muted-foreground">
              {goal.monthlyPaymentCents ? `${formatEuroCompact(goal.monthlyPaymentCents)}/mnd` : ''}
            </p>
          </div>
          <p className="text-[11px] text-muted-foreground ml-6">Loopt</p>
        </div>
      );
    }

    case 'debt': {
      const payoff = goal.monthlyPaymentCents
        ? debtPayoffDate(goal.currentCents, goal.monthlyPaymentCents)
        : 'onbekend';
      return (
        <div>
          <div className="flex items-center justify-between mb-0.5">
            <p className="text-[13px]">
              <span className="mr-1.5">{icon}</span>
              {goal.name}
            </p>
            <p className="text-[13px] tabular-nums text-muted-foreground">
              {formatEuroCompact(goal.currentCents)}
            </p>
          </div>
          <p className="text-[11px] text-muted-foreground ml-6">
            Schuldenvrij {payoff}
            {goal.monthlyPaymentCents ? ` \u00B7 ${formatEuroCompact(goal.monthlyPaymentCents)}/mnd` : ''}
          </p>
        </div>
      );
    }

    case 'pension': {
      return (
        <div>
          <div className="flex items-center justify-between mb-0.5">
            <p className="text-[13px]">
              <span className="mr-1.5">{icon}</span>
              {goal.name}
            </p>
            <p className="text-[13px] tabular-nums text-muted-foreground">
              {formatEuroCompact(goal.currentCents)} / {goal.monthlyTargetCents ? `${formatEuroCompact(goal.monthlyTargetCents)}/mnd` : '?'}
            </p>
          </div>
          <p className="text-[11px] text-muted-foreground ml-6">
            {goal.currentCents > 0 ? 'Loopt' : 'Niet gestart'}
          </p>
        </div>
      );
    }

    case 'investment': {
      return (
        <div>
          <div className="flex items-center justify-between mb-0.5">
            <p className="text-[13px]">
              <span className="mr-1.5">{icon}</span>
              {goal.name}
            </p>
            <p className="text-[13px] tabular-nums text-muted-foreground">
              {formatEuro(goal.currentCents)}
            </p>
          </div>
          <p className="text-[11px] text-muted-foreground ml-6">
            Belegging {goal.targetCents ? '' : '\u00B7 geen doel'}
          </p>
        </div>
      );
    }

    default:
      return (
        <div className="flex items-center justify-between">
          <p className="text-[13px]">
            <span className="mr-1.5">{icon}</span>
            {goal.name}
          </p>
          <p className="text-[13px] tabular-nums text-muted-foreground">
            {formatEuro(goal.currentCents)}
          </p>
        </div>
      );
  }
}
