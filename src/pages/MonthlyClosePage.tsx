import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { formatEuro } from '@/lib/format';

interface CockpitData {
  income: number;
  fixedExpenses: number;
  variableExpenses: number;
  budget: number;
  remaining: number;
  uncategorizedCount: number;
}

interface Goal {
  id: number;
  name: string;
  type: string;
  targetCents: number | null;
  currentCents: number;
  monthlyTargetCents: number | null;
  monthlyPaymentCents: number | null;
  interestRate: number | null;
  priority: number;
  icon: string | null;
}

interface MonthlyPlan {
  id: number;
  month: string;
  plannedVariableBudgetCents: number | null;
  notes: string | null;
  closedAt: string | null;
}

function formatMonth(m: string): string {
  const [year, month] = m.split('-');
  const date = new Date(parseInt(year), parseInt(month) - 1);
  return date.toLocaleDateString('nl-NL', { month: 'long', year: 'numeric' });
}

export default function MonthlyClosePage() {
  const [months, setMonths] = useState<string[]>([]);
  const [selectedMonth, setSelectedMonth] = useState('');
  const [cockpitData, setCockpitData] = useState<CockpitData | null>(null);
  const [goals, setGoals] = useState<Goal[]>([]);
  const [standings, setStandings] = useState<Record<number, string>>({});
  const [nextBudget, setNextBudget] = useState('');
  const [notes, setNotes] = useState('');
  const [closing, setClosing] = useState(false);
  const [closed, setClosed] = useState(false);
  const [plan, setPlan] = useState<MonthlyPlan | null>(null);

  // Load months and goals on mount
  useEffect(() => {
    fetch('/api/dashboard/months')
      .then(r => {
        if (!r.ok) throw new Error(`${r.status}`);
        return r.json();
      })
      .then((m: string[]) => {
        setMonths(m);
        if (m.length > 0) setSelectedMonth(m[0]);
      })
      .catch(() => {});

    fetch('/api/goals')
      .then(r => {
        if (!r.ok) throw new Error(`${r.status}`);
        return r.json();
      })
      .then((g: Goal[]) => {
        setGoals(g);
        const initial: Record<number, string> = {};
        for (const goal of g) {
          initial[goal.id] = String(goal.currentCents / 100);
        }
        setStandings(initial);
      })
      .catch(() => {});
  }, []);

  // Load cockpit data and plan when month changes
  useEffect(() => {
    if (!selectedMonth) return;

    setClosed(false);

    fetch(`/api/cockpit?month=${selectedMonth}`)
      .then(r => {
        if (!r.ok) throw new Error(`${r.status}`);
        return r.json();
      })
      .then((d: CockpitData) => {
        setCockpitData(d);
        setNextBudget(String(d.budget / 100));
      })
      .catch(() => {});

    fetch(`/api/monthly-plan?month=${selectedMonth}`)
      .then(r => {
        if (!r.ok) throw new Error(`${r.status}`);
        return r.json();
      })
      .then((p: MonthlyPlan | null) => {
        setPlan(p);
        if (p?.notes) setNotes(p.notes);
      })
      .catch(() => {});
  }, [selectedMonth]);

  const monthIdx = months.indexOf(selectedMonth);

  async function handleClose() {
    setClosing(true);
    const goalStandings = goals.map(g => ({
      goalId: g.id,
      amountCents: Math.round(parseFloat(standings[g.id] || '0') * 100),
    }));

    const res = await fetch('/api/monthly-close', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        month: selectedMonth,
        goalStandings,
        nextMonthBudget: nextBudget ? Math.round(parseFloat(nextBudget) * 100) : undefined,
        notes: notes || undefined,
      }),
    });

    if (res.ok) {
      setClosed(true);
    }
    setClosing(false);
  }

  const loaded = cockpitData && goals.length > 0;

  return (
    <div className="p-6 pt-8">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-lg font-semibold tracking-tight">Maandafsluiting</h1>
          {selectedMonth && (
            <p className="text-[13px] text-muted-foreground capitalize">{formatMonth(selectedMonth)}</p>
          )}
        </div>
        {months.length > 0 && (
          <div className="flex items-center gap-1">
            <Button
              variant="ghost"
              size="sm"
              className="h-7 w-7 p-0 rounded-lg"
              disabled={monthIdx >= months.length - 1}
              onClick={() => setSelectedMonth(months[monthIdx + 1])}
            >
              &larr;
            </Button>
            <select
              role="combobox"
              className="text-[13px] border border-border/50 rounded-lg px-2.5 py-1 bg-card text-foreground capitalize"
              value={selectedMonth}
              onChange={e => setSelectedMonth(e.target.value)}
            >
              {months.map(m => (
                <option key={m} value={m}>{formatMonth(m)}</option>
              ))}
            </select>
            <Button
              variant="ghost"
              size="sm"
              className="h-7 w-7 p-0 rounded-lg"
              disabled={monthIdx <= 0}
              onClick={() => setSelectedMonth(months[monthIdx - 1])}
            >
              &rarr;
            </Button>
          </div>
        )}
      </div>

      {!loaded ? (
        <p className="text-[13px] text-muted-foreground">Laden...</p>
      ) : closed ? (
        <div className="space-y-4">
          <Card className="border-border/50">
            <div className="px-6 py-4">
              <p className="text-[13px]">
                Maand afgesloten! Snapshots opgeslagen voor {goals.length} doelen.
              </p>
              <Link to="/" className="text-[13px] text-primary hover:underline mt-2 inline-block">
                Terug naar cockpit
              </Link>
            </div>
          </Card>
        </div>
      ) : (
        <div className="space-y-4">
          {plan?.closedAt && (
            <p className="text-[13px] text-muted-foreground">
              Deze maand is al afgesloten op {new Date(plan.closedAt).toLocaleDateString('nl-NL', { day: 'numeric', month: 'long', year: 'numeric' })}.
            </p>
          )}

          {/* Samenvatting */}
          <Card className="border-border/50">
            <div className="px-6 py-4 space-y-2">
              <h2 className="text-[13px] font-semibold">Samenvatting</h2>
              <div className="space-y-1 text-[13px]">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Inkomen</span>
                  <span className="tabular-nums">{formatEuro(cockpitData.income)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Vaste lasten</span>
                  <span className="tabular-nums">{formatEuro(cockpitData.fixedExpenses)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Variabel</span>
                  <span className="tabular-nums">{formatEuro(cockpitData.variableExpenses)}</span>
                </div>
                <div className="border-t border-border/50 pt-1 mt-1">
                  <div className="flex justify-between font-medium">
                    <span>Over</span>
                    <span className="tabular-nums">{formatEuro(cockpitData.remaining)}</span>
                  </div>
                </div>
              </div>
            </div>
          </Card>

          {/* Standen bijwerken */}
          <Card className="border-border/50">
            <div className="px-6 py-4 space-y-3">
              <h2 className="text-[13px] font-semibold">Standen bijwerken</h2>
              <div className="space-y-2">
                {goals.map(goal => (
                  <div key={goal.id} className="flex items-center gap-3">
                    <span className="text-[13px] w-4 text-center">{goal.icon ?? ''}</span>
                    <span className="text-[13px] flex-1">{goal.name}</span>
                    <input
                      type="number"
                      step="0.01"
                      className="text-[13px] border border-border/50 rounded-lg px-2.5 py-1.5 bg-card text-foreground tabular-nums w-28 text-right"
                      value={standings[goal.id] ?? ''}
                      onChange={e => setStandings(prev => ({ ...prev, [goal.id]: e.target.value }))}
                    />
                    <span className="text-[11px] text-muted-foreground w-24 text-right">
                      (was {formatEuro(goal.currentCents)})
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </Card>

          {/* Volgende maand */}
          <Card className="border-border/50">
            <div className="px-6 py-4 space-y-3">
              <h2 className="text-[13px] font-semibold">Volgende maand</h2>
              <div className="space-y-2">
                <div className="flex items-center gap-3">
                  <label htmlFor="next-budget" className="text-[13px] text-muted-foreground flex-1">
                    Variabel budget
                  </label>
                  <input
                    id="next-budget"
                    type="number"
                    step="0.01"
                    className="text-[13px] border border-border/50 rounded-lg px-2.5 py-1.5 bg-card text-foreground tabular-nums w-28 text-right"
                    value={nextBudget}
                    onChange={e => setNextBudget(e.target.value)}
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <label htmlFor="close-notes" className="text-[13px] text-muted-foreground">
                    Notities
                  </label>
                  <textarea
                    id="close-notes"
                    className="text-[13px] border border-border/50 rounded-lg px-2.5 py-1.5 bg-card text-foreground resize-none"
                    rows={3}
                    value={notes}
                    onChange={e => setNotes(e.target.value)}
                  />
                </div>
              </div>
            </div>
          </Card>

          <Button
            className="w-full"
            disabled={closing}
            onClick={handleClose}
          >
            {closing ? 'Bezig...' : 'Maand afsluiten'}
          </Button>
        </div>
      )}
    </div>
  );
}
