import { useEffect, useState } from 'react';
import { Card } from '@/components/ui/card';

import { MonthSelector } from '@/components/MonthSelector';
import { PageLayout } from '@/components/PageLayout';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from '@/components/ui/chart';
import { BarChart, Bar, XAxis, YAxis, Cell, LineChart, Line, Area, Legend } from 'recharts';
import { formatEuro, formatEuroCompact, formatMonth, formatMonthShort, extractCounterparty, formatDateShort, cssVar } from '@/lib/format';

interface CategoryBreakdown {
  categoryId: number | null;
  name: string;
  color: string;
  totalCents: number;
  count: number;
}

interface TopExpense {
  id: number;
  description: string;
  amountCents: number;
  date: string;
}

interface DashboardData {
  totalExpenses: number;
  totalIncome: number;
  net: number;
  categoryBreakdown: CategoryBreakdown[];
  topExpenses: TopExpense[];
  uncategorizedCount: number;
}

interface TrendMonth {
  month: string;
  totalExpenses: number;
  totalIncome: number;
}

const ACCOUNT_LABELS: Record<string, string> = {
  'bunq-prive': 'Bunq',
};

export default function DashboardPage() {
  useEffect(() => { document.title = 'Lumina — Analyse'; }, []);

  const [months, setMonths] = useState<string[]>([]);
  const [selectedMonth, setSelectedMonth] = useState<string>('');
  const [accounts, setAccounts] = useState<string[]>([]);
  const [selectedAccount, setSelectedAccount] = useState<string>('');
  const [data, setData] = useState<DashboardData | null>(null);
  const [prevData, setPrevData] = useState<DashboardData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState('overview');
  const [trendData, setTrendData] = useState<TrendMonth[]>([]);

  const accountParam = selectedAccount ? `&account=${selectedAccount}` : '';

  useEffect(() => {
    fetch('/api/accounts')
      .then(r => r.json())
      .then(setAccounts)
      .catch(() => {});
  }, []);

  useEffect(() => {
    const q = selectedAccount ? `?account=${selectedAccount}` : '';
    fetch(`/api/dashboard/months${q}`)
      .then(r => {
        if (!r.ok) throw new Error(`${r.status}`);
        return r.json();
      })
      .then((m: string[]) => {
        setMonths(m);
        if (m.length > 0) setSelectedMonth(m[0]);
      })
      .catch(() => setError('Kan geen verbinding maken met de server'));
  }, [selectedAccount]);

  useEffect(() => {
    if (!selectedMonth) return;
    fetch(`/api/dashboard?month=${selectedMonth}${accountParam}`)
      .then(r => {
        if (!r.ok) throw new Error(`${r.status}`);
        return r.json();
      })
      .then(setData)
      .catch(() => setError('Dashboard data laden mislukt'));
  }, [selectedMonth, accountParam]);

  const monthIdx = months.indexOf(selectedMonth);

  // Fetch previous month for KPI delta comparison
  useEffect(() => {
    const prevMonth = monthIdx >= 0 && monthIdx < months.length - 1 ? months[monthIdx + 1] : null;
    if (!prevMonth) {
      setPrevData(null);
      return;
    }
    fetch(`/api/dashboard?month=${prevMonth}${accountParam}`)
      .then(r => {
        if (!r.ok) throw new Error(`${r.status}`);
        return r.json();
      })
      .then(setPrevData)
      .catch(() => setPrevData(null));
  }, [selectedMonth, accountParam, monthIdx, months]);

  useEffect(() => {
    if (activeTab !== 'trends') return;
    fetch(`/api/dashboard/trends?months=6${accountParam}`)
      .then(r => r.json())
      .then(setTrendData)
      .catch(() => {});
  }, [activeTab, accountParam]);

  function deltaLabel(current: number, previous: number | undefined): string | null {
    if (previous === undefined || previous === 0) return null;
    const pct = Math.round(((current - previous) / Math.abs(previous)) * 100);
    if (pct === 0) return null;
    return `${pct > 0 ? '+' : ''}${pct}%`;
  }

  const chartData = (data?.categoryBreakdown.map(c => ({
    name: c.name,
    amount: Math.abs(c.totalCents) / 100,
    fill: c.color,
  })) ?? []).sort((a, b) => b.amount - a.amount);

  const chartConfig: ChartConfig = {
    amount: { label: 'Bedrag' },
  };

  const trendChartData = trendData.map(t => ({
    month: formatMonthShort(t.month),
    uitgaven: Math.abs(t.totalExpenses) / 100,
    inkomen: t.totalIncome / 100,
    netto: (t.totalIncome + t.totalExpenses) / 100,
  }));

  const colorPositive = cssVar('--color-positive', '#34d399');
  const colorNegative = cssVar('--color-negative', '#f87171');
  const colorNeutral = cssVar('--color-chart-neutral', '#60a5fa');
  const tickColor = cssVar('--muted-foreground', 'oklch(0.60 0.01 260)');

  const trendBarConfig: ChartConfig = {
    uitgaven: { label: 'Uitgaven', color: colorNegative },
    inkomen: { label: 'Inkomen', color: colorPositive },
  };

  const trendLineConfig: ChartConfig = {
    netto: { label: 'Netto', color: colorNeutral },
  };

  return (
    <PageLayout
      title="Analyse"
      subtitle={selectedMonth ? formatMonth(selectedMonth) : undefined}
      actions={months.length > 0 ? (
        <div className="flex items-center gap-3">
          {accounts.length > 1 && (
            <select
              className="input-base py-1"
              value={selectedAccount}
              onChange={e => setSelectedAccount(e.target.value)}
            >
              <option value="">Alle rekeningen</option>
              {accounts.map(a => (
                <option key={a} value={a}>{ACCOUNT_LABELS[a] ?? a}</option>
              ))}
            </select>
          )}
          <MonthSelector months={months} selectedMonth={selectedMonth} onSelect={setSelectedMonth} />
        </div>
      ) : undefined}
    >
      {error ? (
        <p className="text-[13px] text-negative">{error}</p>
      ) : !data ? (
        <p className="text-[13px] text-muted-foreground">
          {months.length === 0 ? 'Geen data. Importeer eerst transacties.' : 'Laden...'}
        </p>
      ) : (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-8">
            <Card className="p-4">
              <p className="text-[11px] uppercase tracking-wider text-muted-foreground mb-1">Uitgaven</p>
              <p className="text-lg font-semibold tabular-nums text-negative">
                {formatEuro(data.totalExpenses)}
              </p>
              {(() => {
                const d = deltaLabel(Math.abs(data.totalExpenses), prevData ? Math.abs(prevData.totalExpenses) : undefined);
                if (!d) return null;
                // For expenses: increase is bad (red), decrease is good (green)
                const isUp = d.startsWith('+');
                return <p className={`text-[11px] tabular-nums mt-0.5 ${isUp ? 'text-negative/70' : 'text-positive/70'}`}>{d} vs vorige maand</p>;
              })()}
            </Card>
            <Card className="p-4">
              <p className="text-[11px] uppercase tracking-wider text-muted-foreground mb-1">Inkomen</p>
              <p className="text-lg font-semibold tabular-nums text-positive">
                {formatEuro(data.totalIncome)}
              </p>
              {(() => {
                const d = deltaLabel(data.totalIncome, prevData?.totalIncome);
                if (!d) return null;
                const isUp = d.startsWith('+');
                return <p className={`text-[11px] tabular-nums mt-0.5 ${isUp ? 'text-positive/70' : 'text-negative/70'}`}>{d} vs vorige maand</p>;
              })()}
            </Card>
            <Card className="p-4">
              <p className="text-[11px] uppercase tracking-wider text-muted-foreground mb-1">Netto</p>
              <p className={`text-lg font-semibold tabular-nums ${data.net >= 0 ? 'text-positive' : 'text-negative'}`}>
                {formatEuro(data.net)}
              </p>
              {(() => {
                const d = deltaLabel(data.net, prevData?.net);
                if (!d) return null;
                const isUp = d.startsWith('+');
                return <p className={`text-[11px] tabular-nums mt-0.5 ${isUp ? 'text-positive/70' : 'text-negative/70'}`}>{d} vs vorige maand</p>;
              })()}
            </Card>
          </div>

          <Tabs value={activeTab} onValueChange={setActiveTab}>
            <TabsList>
              <TabsTrigger value="overview">Overzicht</TabsTrigger>
              <TabsTrigger value="trends">Trends</TabsTrigger>
            </TabsList>

            <TabsContent value="overview" className="space-y-6 mt-4">
              {chartData.length > 0 && (
                <Card className="p-5">
                  <h2 className="text-[13px] font-medium text-muted-foreground mb-4">Uitgaven per categorie</h2>
                  <ChartContainer config={chartConfig} className="h-[400px] w-full">
                    <BarChart
                      data={chartData}
                      layout="vertical"
                      margin={{ left: 110, right: 30, top: 0, bottom: 0 }}
                    >
                      <XAxis
                        type="number"
                        tickFormatter={(v: number) => formatEuroCompact(v * 100)}
                        tick={{ fontSize: 11, fill: tickColor }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <YAxis
                        type="category"
                        dataKey="name"
                        width={100}
                        tick={{ fontSize: 12, fill: tickColor }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <ChartTooltip
                        content={
                          <ChartTooltipContent
                            formatter={(value) => formatEuro(Number(value) * 100)}
                          />
                        }
                      />
                      <Bar dataKey="amount" radius={[0, 6, 6, 0]} barSize={20}>
                        {chartData.map((entry, index) => (
                          <Cell key={index} fill={entry.fill} fillOpacity={0.8} />
                        ))}
                      </Bar>
                    </BarChart>
                  </ChartContainer>
                </Card>
              )}

              {data.topExpenses.length > 0 && (
                <Card className="p-5">
                  <h2 className="text-[13px] font-medium text-muted-foreground mb-3">Top 5 uitgaven</h2>
                  <div className="space-y-2">
                    {data.topExpenses.map(tx => (
                      <div key={tx.id} className="flex items-center justify-between">
                        <div className="min-w-0 flex-1">
                          <p className="text-[13px] truncate capitalize">{extractCounterparty(tx.description)}</p>
                          <p className="text-[11px] text-muted-foreground">{formatDateShort(tx.date)}</p>
                        </div>
                        <p className="text-[13px] font-medium tabular-nums text-negative ml-4 shrink-0">
                          {formatEuro(tx.amountCents)}
                        </p>
                      </div>
                    ))}
                  </div>
                </Card>
              )}

            </TabsContent>

            <TabsContent value="trends" className="space-y-6 mt-4">
              {trendChartData.length > 0 ? (
                <>
                  <Card className="p-5">
                    <h2 className="text-[13px] font-medium text-muted-foreground mb-4">Inkomen vs uitgaven</h2>
                    <ChartContainer config={trendBarConfig} className="h-[300px] w-full">
                      <BarChart
                        data={trendChartData}
                        margin={{ left: 10, right: 10, top: 10, bottom: 0 }}
                      >
                        <XAxis
                          dataKey="month"
                          tick={{ fontSize: 11, fill: tickColor }}
                          axisLine={false}
                          tickLine={false}
                        />
                        <YAxis
                          tickFormatter={(v: number) => formatEuroCompact(v * 100)}
                          tick={{ fontSize: 11, fill: tickColor }}
                          axisLine={false}
                          tickLine={false}
                        />
                        <ChartTooltip
                          content={
                            <ChartTooltipContent
                              formatter={(value) => formatEuro(Number(value) * 100)}
                            />
                          }
                        />
                        <Legend
                          wrapperStyle={{ fontSize: '11px' }}
                        />
                        <Bar dataKey="inkomen" fill={colorPositive} fillOpacity={0.8} radius={[4, 4, 0, 0]} />
                        <Bar dataKey="uitgaven" fill={colorNegative} fillOpacity={0.8} radius={[4, 4, 0, 0]} />
                      </BarChart>
                    </ChartContainer>
                  </Card>

                  <Card className="p-5">
                    <h2 className="text-[13px] font-medium text-muted-foreground mb-4">Netto per maand</h2>
                    <ChartContainer config={trendLineConfig} className="h-[250px] w-full">
                      <LineChart
                        data={trendChartData}
                        margin={{ left: 10, right: 10, top: 10, bottom: 0 }}
                      >
                        <defs>
                          <linearGradient id="nettoGradient" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stopColor={colorNeutral} stopOpacity={0.3} />
                            <stop offset="100%" stopColor={colorNeutral} stopOpacity={0} />
                          </linearGradient>
                        </defs>
                        <XAxis
                          dataKey="month"
                          tick={{ fontSize: 11, fill: tickColor }}
                          axisLine={false}
                          tickLine={false}
                        />
                        <YAxis
                          tickFormatter={(v: number) => formatEuroCompact(v * 100)}
                          tick={{ fontSize: 11, fill: tickColor }}
                          axisLine={false}
                          tickLine={false}
                        />
                        <ChartTooltip
                          content={
                            <ChartTooltipContent
                              formatter={(value) => formatEuro(Number(value) * 100)}
                            />
                          }
                        />
                        <Area
                          type="monotone"
                          dataKey="netto"
                          fill="url(#nettoGradient)"
                          stroke="none"
                        />
                        <Line
                          type="monotone"
                          dataKey="netto"
                          stroke={colorNeutral}
                          strokeWidth={2}
                          dot={{ fill: colorNeutral, r: 4 }}
                        />
                      </LineChart>
                    </ChartContainer>
                  </Card>
                </>
              ) : (
                <p className="text-[13px] text-muted-foreground">Laden...</p>
              )}
            </TabsContent>
          </Tabs>
        </>
      )}
    </PageLayout>
  );
}
