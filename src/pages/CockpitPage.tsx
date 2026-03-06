import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { MonthWrapUpCard } from '@/components/MonthWrapUpCard';
import { PageLayout } from '@/components/PageLayout';
import { useMonths } from '@/hooks/useMonths';
import { formatEuro, formatEuroCompact, formatMonth, goalTypeColor } from '@/lib/format';
import type { Goal, CockpitData } from '@/lib/types';

const AnalyticsSection = lazy(() => import('@/components/AnalyticsSection'));

function debtPayoffDate(currentCents: number, monthlyPaymentCents: number): string {
  if (!monthlyPaymentCents || monthlyPaymentCents <= 0) return 'onbekend';
  const monthsRemaining = Math.ceil(currentCents / monthlyPaymentCents);
  const now = new Date();
  const target = new Date(now.getFullYear(), now.getMonth() + monthsRemaining);
  return target.toLocaleDateString('nl-NL', { month: 'long', year: 'numeric' });
}

function progressBarColor(spent: number, budget: number, dayOfMonth: number, daysInMonth: number): string {
  const style = getComputedStyle(document.documentElement);
  const positive = style.getPropertyValue('--color-positive').trim() || '#34d399';
  const warning = style.getPropertyValue('--color-warning').trim() || '#facc15';
  const negative = style.getPropertyValue('--color-negative').trim() || '#f43f5e';
  if (budget <= 0) return negative;
  const spentRatio = Math.abs(spent) / budget;
  const paceRatio = dayOfMonth / daysInMonth;
  if (spentRatio <= paceRatio) return positive;
  if (spentRatio <= paceRatio * 1.2) return warning;
  return negative;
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
  useEffect(() => { document.title = 'Lumina — Cockpit'; }, []);

  const { months, selectedMonth, loading: monthsLoading } = useMonths();
  const [data, setData] = useState<CockpitData | null>(null);
  const [goals, setGoals] = useState<Goal[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [analyticsVisible, setAnalyticsVisible] = useState(false);
  const sentinelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = sentinelRef.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      ([entry]) => { if (entry.isIntersecting) setAnalyticsVisible(true); },
      { rootMargin: '200px' },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [data]);

  const now = new Date();
  const dayOfMonth = now.getDate();
  const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const todayPct = (dayOfMonth / daysInMonth) * 100;

  useEffect(() => {
    fetch('/api/goals')
      .then(r => {
        if (!r.ok) throw new Error(`${r.status}`);
        return r.json();
      })
      .then(setGoals)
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

  return (
    <PageLayout
      title={greeting()}
      subtitle={selectedMonth ? formatMonth(selectedMonth) : undefined}
    >

      {error ? (
        <p className="text-[13px] text-negative">{error}</p>
      ) : !data ? (
        !monthsLoading && months.length === 0 ? (
          <Card className="p-6 border-dashed">
            <p className="text-[13px] font-medium mb-1">Welkom bij Lumina</p>
            <p className="text-[13px] text-muted-foreground mb-4">
              Importeer je eerste banktransacties om je cockpit te vullen.
            </p>
            <Button asChild size="sm">
              <Link to="/import">Transacties importeren</Link>
            </Button>
          </Card>
        ) : (
          <p className="text-[13px] text-muted-foreground">Laden...</p>
        )
      ) : (
        <>
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left column */}
          <div className="lg:col-span-8 space-y-6">
            {/* Hero: Nog te besteden / Budget overschreden */}
            <div>
              <p className={`mb-1 ${data.remaining < 0 ? 'text-sm font-semibold text-negative' : 'text-xs uppercase tracking-wider text-muted-foreground'}`}>
                {data.remaining < 0 ? 'Budget overschreden' : 'Nog te besteden'}
              </p>
              <p className={`text-5xl font-bold tabular-nums font-serif ${data.remaining < 0 ? 'text-negative' : ''}`}>
                {data.remaining < 0 ? formatEuro(Math.abs(data.remaining)) : formatEuro(data.remaining)}
              </p>
              <div className="mt-4 h-2 rounded-full bg-muted overflow-hidden relative" data-testid="budget-progress">
                <div
                  data-testid="budget-progress-fill"
                  className="h-full rounded-full transition-all"
                  style={{
                    width: `${Math.max(0, Math.min(100, ((data.budget - data.remaining) / data.budget) * 100))}%`,
                    backgroundColor: progressBarColor(data.variableExpenses, data.budget, dayOfMonth, daysInMonth),
                  }}
                />
                <div
                  data-testid="today-marker"
                  className="absolute top-0 bottom-0 w-0.5 bg-foreground/40"
                  style={{ left: `${todayPct}%` }}
                />
              </div>
              <p className="text-[11px] text-muted-foreground mt-1.5">
                van {formatEuro(data.budget)}
              </p>
            </div>

            {/* Breakdown */}
            <div className="border-t border-border/50 pt-4 space-y-1.5">
              <div className="flex items-center justify-between">
                <p className="text-sm text-muted-foreground">Inkomen</p>
                <p className="text-sm tabular-nums">
                  {formatEuro(data.income)}
                </p>
              </div>
              <div className="flex items-center justify-between">
                <p className="text-sm text-muted-foreground">Vaste lasten</p>
                <p className="text-sm tabular-nums">
                  {formatEuro(Math.abs(data.fixedExpenses))}
                </p>
              </div>
              <div className="flex items-center justify-between">
                <p className="text-sm text-muted-foreground">Variabel</p>
                <p className="text-sm tabular-nums">
                  {formatEuro(Math.abs(data.variableExpenses))}
                </p>
              </div>
            </div>

            {/* Uncategorized warning — hidden in last 3 days when MonthWrapUpCard covers it */}
            {data.uncategorizedCount > 0 && dayOfMonth <= daysInMonth - 3 && (
              <Card className="p-4 border-warning/30">
                <div className="flex items-center justify-between">
                  <p className="text-[13px] text-warning">
                    {data.uncategorizedCount} ongecategoriseerde transactie{data.uncategorizedCount !== 1 ? 's' : ''}
                  </p>
                  <Link
                    to="/transactions?uncategorized=true"
                    className="text-sm text-warning hover:text-warning/80 font-medium"
                  >
                    Categoriseer
                  </Link>
                </div>
              </Card>
            )}
          </div>

          {/* Right column (sidebar) */}
          <div className="lg:col-span-4 space-y-6 lg:sticky lg:top-16 lg:max-h-[calc(100vh-5rem)] lg:overflow-y-auto">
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
            <MonthWrapUpCard
              month={selectedMonth}
              uncategorizedCount={data.uncategorizedCount}
            />
          </div>
        </div>

        {/* Analytics section — lazy loaded on scroll */}
        <div ref={sentinelRef} className="border-t border-border/50 pt-6 mt-6">
          {analyticsVisible && (
            <Suspense fallback={<p className="text-[13px] text-muted-foreground">Analyse laden...</p>}>
              <AnalyticsSection selectedMonth={selectedMonth} />
            </Suspense>
          )}
        </div>
        </>
      )}
    </PageLayout>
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
                  className="h-full rounded-full transition-all"
                  style={{ width: `${Math.min(100, pct)}%`, backgroundColor: goalTypeColor(goal.type) }}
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
