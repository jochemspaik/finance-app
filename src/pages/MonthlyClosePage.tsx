import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { MonthSelector } from '@/components/MonthSelector';
import { toast } from 'sonner';
import { formatEuro, formatMonth } from '@/lib/format';
import type { CockpitData, Goal, MonthlyPlan } from '@/lib/types';

export default function MonthlyClosePage() {
  useEffect(() => { document.title = 'Lumina — Maandafsluiting'; }, []);

  const [months, setMonths] = useState<string[]>([]);
  const [selectedMonth, setSelectedMonth] = useState('');
  const [cockpitData, setCockpitData] = useState<CockpitData | null>(null);
  const [goals, setGoals] = useState<Goal[]>([]);
  const [goalsLoaded, setGoalsLoaded] = useState(false);
  const [standings, setStandings] = useState<Record<number, string>>({});
  const [nextBudget, setNextBudget] = useState('');
  const [notes, setNotes] = useState('');
  const [closing, setClosing] = useState(false);
  const [closed, setClosed] = useState(false);
  const [plan, setPlan] = useState<MonthlyPlan | null>(null);
  const [error, setError] = useState<string | null>(null);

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
      .catch(() => setError('Kan geen verbinding maken met de server'));

    fetch('/api/goals')
      .then(r => {
        if (!r.ok) throw new Error(`${r.status}`);
        return r.json();
      })
      .then((g: Goal[]) => {
        setGoals(g);
        setGoalsLoaded(true);
        const initial: Record<number, string> = {};
        for (const goal of g) {
          initial[goal.id] = String(goal.currentCents / 100);
        }
        setStandings(initial);
      })
      .catch(() => setError('Kan doelen niet laden'));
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
        setNextBudget(String(d.budget / 100).replace('.', ','));
      })
      .catch(() => setError('Cockpit data laden mislukt'));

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

  async function handleClose() {
    setClosing(true);
    try {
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
          nextMonthBudget: nextBudget ? Math.round(parseFloat(nextBudget.replace(',', '.')) * 100) : undefined,
          notes: notes || undefined,
        }),
      });

      if (res.ok) {
        setClosed(true);
        toast.success('Maand afgesloten');
      } else {
        toast.error('Afsluiten mislukt');
      }
    } catch {
      toast.error('Afsluiten mislukt');
    } finally {
      setClosing(false);
    }
  }

  const loaded = cockpitData && goalsLoaded;

  return (
    <div className="p-6 pt-8">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-lg font-semibold tracking-tight">Maandafsluiting</h1>
          {selectedMonth && (
            <p className="text-[13px] text-muted-foreground capitalize">{formatMonth(selectedMonth)}</p>
          )}
        </div>
        <MonthSelector months={months} selectedMonth={selectedMonth} onSelect={setSelectedMonth} />
      </div>

      {error ? (
        <p className="text-[13px] text-red-400">{error}</p>
      ) : !loaded ? (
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
                    <div className="flex items-center gap-1.5">
                      <span className="text-[13px] text-muted-foreground">€</span>
                      <input
                        type="number"
                        step="0.01"
                        className="text-[13px] border border-border/50 rounded-lg px-2.5 py-1.5 bg-card text-foreground tabular-nums w-28 text-right"
                        value={standings[goal.id] ?? ''}
                        onChange={e => setStandings(prev => ({ ...prev, [goal.id]: e.target.value }))}
                      />
                    </div>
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
                  <div className="flex items-center gap-1.5">
                    <span className="text-[13px] text-muted-foreground">€</span>
                    <input
                      id="next-budget"
                      type="text"
                      inputMode="decimal"
                      className="text-[13px] border border-border/50 rounded-lg px-2.5 py-1.5 bg-card text-foreground tabular-nums w-28 text-right"
                      value={nextBudget}
                      onChange={e => setNextBudget(e.target.value)}
                    />
                  </div>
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
