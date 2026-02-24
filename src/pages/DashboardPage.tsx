import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from '@/components/ui/chart';
import { BarChart, Bar, XAxis, YAxis, Cell, LineChart, Line, Legend, CartesianGrid } from 'recharts';
import { formatEuro, formatEuroCompact } from '@/lib/format';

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

function formatMonthShort(m: string): string {
  const [year, month] = m.split('-');
  const date = new Date(parseInt(year), parseInt(month) - 1);
  return date.toLocaleDateString('nl-NL', { month: 'short' });
}

const ACCOUNT_LABELS: Record<string, string> = {
  'revolut-holdings': 'Revolut',
  'bunq-prive': 'Bunq',
};

export default function DashboardPage() {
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

  function formatMonth(m: string): string {
    const [year, month] = m.split('-');
    const date = new Date(parseInt(year), parseInt(month) - 1);
    return date.toLocaleDateString('nl-NL', { month: 'long', year: 'numeric' });
  }

  function deltaLabel(current: number, previous: number | undefined): string | null {
    if (previous === undefined || previous === 0) return null;
    const pct = Math.round(((current - previous) / Math.abs(previous)) * 100);
    if (pct === 0) return null;
    return `${pct > 0 ? '+' : ''}${pct}%`;
  }

  const chartData = data?.categoryBreakdown.map(c => ({
    name: c.name,
    amount: Math.abs(c.totalCents) / 100,
    fill: c.color,
  })) ?? [];

  const chartConfig: ChartConfig = {
    amount: { label: 'Bedrag' },
  };

  const trendChartData = trendData.map(t => ({
    month: formatMonthShort(t.month),
    uitgaven: Math.abs(t.totalExpenses) / 100,
    inkomen: t.totalIncome / 100,
    netto: (t.totalIncome + t.totalExpenses) / 100,
  }));

  const trendBarConfig: ChartConfig = {
    uitgaven: { label: 'Uitgaven', color: '#f87171' },
    inkomen: { label: 'Inkomen', color: '#34d399' },
  };

  const trendLineConfig: ChartConfig = {
    netto: { label: 'Netto', color: '#60a5fa' },
  };

  return (
    <div className="p-6 pt-8">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-lg font-semibold tracking-tight">Dashboard</h1>
          {selectedMonth && (
            <p className="text-[13px] text-muted-foreground capitalize">{formatMonth(selectedMonth)}</p>
          )}
        </div>
        {months.length > 0 && (
          <div className="flex items-center gap-3">
            {accounts.length > 1 && (
              <select
                className="text-[13px] border border-border/50 rounded-lg px-2.5 py-1 bg-card text-foreground"
                value={selectedAccount}
                onChange={e => setSelectedAccount(e.target.value)}
              >
                <option value="">Alle rekeningen</option>
                {accounts.map(a => (
                  <option key={a} value={a}>{ACCOUNT_LABELS[a] ?? a}</option>
                ))}
              </select>
            )}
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
          </div>
        )}
      </div>

      {error ? (
        <p className="text-[13px] text-red-400">{error}</p>
      ) : !data ? (
        <p className="text-[13px] text-muted-foreground">
          {months.length === 0 ? 'Geen data. Importeer eerst transacties.' : 'Laden...'}
        </p>
      ) : (
        <>
          <div className="grid grid-cols-3 gap-3 mb-6">
            <Card className="p-4 border-border/50">
              <p className="text-[11px] uppercase tracking-wider text-muted-foreground mb-1">Uitgaven</p>
              <p className="text-lg font-semibold tabular-nums text-red-400">
                {formatEuro(data.totalExpenses)}
              </p>
              {(() => {
                const d = deltaLabel(Math.abs(data.totalExpenses), prevData ? Math.abs(prevData.totalExpenses) : undefined);
                if (!d) return null;
                // For expenses: increase is bad (red), decrease is good (green)
                const isUp = d.startsWith('+');
                return <p className={`text-[11px] tabular-nums mt-0.5 ${isUp ? 'text-red-400/70' : 'text-emerald-400/70'}`}>{d} vs vorige maand</p>;
              })()}
            </Card>
            <Card className="p-4 border-border/50">
              <p className="text-[11px] uppercase tracking-wider text-muted-foreground mb-1">Inkomen</p>
              <p className="text-lg font-semibold tabular-nums text-emerald-400">
                {formatEuro(data.totalIncome)}
              </p>
              {(() => {
                const d = deltaLabel(data.totalIncome, prevData?.totalIncome);
                if (!d) return null;
                const isUp = d.startsWith('+');
                return <p className={`text-[11px] tabular-nums mt-0.5 ${isUp ? 'text-emerald-400/70' : 'text-red-400/70'}`}>{d} vs vorige maand</p>;
              })()}
            </Card>
            <Card className="p-4 border-border/50">
              <p className="text-[11px] uppercase tracking-wider text-muted-foreground mb-1">Netto</p>
              <p className={`text-lg font-semibold tabular-nums ${data.net >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
                {formatEuro(data.net)}
              </p>
              {(() => {
                const d = deltaLabel(data.net, prevData?.net);
                if (!d) return null;
                const isUp = d.startsWith('+');
                return <p className={`text-[11px] tabular-nums mt-0.5 ${isUp ? 'text-emerald-400/70' : 'text-red-400/70'}`}>{d} vs vorige maand</p>;
              })()}
            </Card>
          </div>

          <Tabs value={activeTab} onValueChange={setActiveTab}>
            <TabsList>
              <TabsTrigger value="overview">Overzicht</TabsTrigger>
              <TabsTrigger value="trends">Trends</TabsTrigger>
            </TabsList>

            <TabsContent value="overview" className="space-y-4 mt-4">
              {chartData.length > 0 && (
                <Card className="p-5 border-border/50">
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
                        tick={{ fontSize: 11, fill: 'oklch(0.60 0.01 260)' }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <YAxis
                        type="category"
                        dataKey="name"
                        width={100}
                        tick={{ fontSize: 12, fill: 'oklch(0.75 0 0)' }}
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
                <Card className="p-5 border-border/50">
                  <h2 className="text-[13px] font-medium text-muted-foreground mb-3">Top 5 uitgaven</h2>
                  <div className="space-y-2">
                    {data.topExpenses.map(tx => (
                      <div key={tx.id} className="flex items-center justify-between">
                        <div className="min-w-0 flex-1">
                          <p className="text-[13px] truncate">{tx.description}</p>
                          <p className="text-[11px] text-muted-foreground">{tx.date}</p>
                        </div>
                        <p className="text-[13px] font-medium tabular-nums text-red-400 ml-4 shrink-0">
                          {formatEuro(tx.amountCents)}
                        </p>
                      </div>
                    ))}
                  </div>
                </Card>
              )}

              {data.uncategorizedCount > 0 && (
                <Card className="p-5 border-border/50 border-amber-400/30">
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-[13px] font-medium text-amber-400">
                        {data.uncategorizedCount} ongecategoriseerde transactie{data.uncategorizedCount !== 1 ? 's' : ''}
                      </p>
                      <p className="text-[11px] text-muted-foreground mt-0.5">
                        Categoriseer ze voor een beter overzicht
                      </p>
                    </div>
                    <Link
                      to="/review"
                      className="text-[13px] text-amber-400 hover:text-amber-300 font-medium"
                    >
                      Categoriseer met AI
                    </Link>
                  </div>
                </Card>
              )}
            </TabsContent>

            <TabsContent value="trends" className="space-y-4 mt-4">
              {trendChartData.length > 0 ? (
                <>
                  <Card className="p-5 border-border/50">
                    <h2 className="text-[13px] font-medium text-muted-foreground mb-4">Inkomen vs uitgaven</h2>
                    <ChartContainer config={trendBarConfig} className="h-[300px] w-full">
                      <BarChart
                        data={trendChartData}
                        margin={{ left: 10, right: 10, top: 10, bottom: 0 }}
                      >
                        <CartesianGrid strokeDasharray="3 3" stroke="oklch(0.30 0 0)" />
                        <XAxis
                          dataKey="month"
                          tick={{ fontSize: 11, fill: 'oklch(0.60 0.01 260)' }}
                          axisLine={false}
                          tickLine={false}
                        />
                        <YAxis
                          tickFormatter={(v: number) => formatEuroCompact(v * 100)}
                          tick={{ fontSize: 11, fill: 'oklch(0.60 0.01 260)' }}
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
                        <Bar dataKey="inkomen" fill="#34d399" fillOpacity={0.8} radius={[4, 4, 0, 0]} />
                        <Bar dataKey="uitgaven" fill="#f87171" fillOpacity={0.8} radius={[4, 4, 0, 0]} />
                      </BarChart>
                    </ChartContainer>
                  </Card>

                  <Card className="p-5 border-border/50">
                    <h2 className="text-[13px] font-medium text-muted-foreground mb-4">Netto per maand</h2>
                    <ChartContainer config={trendLineConfig} className="h-[250px] w-full">
                      <LineChart
                        data={trendChartData}
                        margin={{ left: 10, right: 10, top: 10, bottom: 0 }}
                      >
                        <CartesianGrid strokeDasharray="3 3" stroke="oklch(0.30 0 0)" />
                        <XAxis
                          dataKey="month"
                          tick={{ fontSize: 11, fill: 'oklch(0.60 0.01 260)' }}
                          axisLine={false}
                          tickLine={false}
                        />
                        <YAxis
                          tickFormatter={(v: number) => formatEuroCompact(v * 100)}
                          tick={{ fontSize: 11, fill: 'oklch(0.60 0.01 260)' }}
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
                        <Line
                          type="monotone"
                          dataKey="netto"
                          stroke="#60a5fa"
                          strokeWidth={2}
                          dot={{ fill: '#60a5fa', r: 4 }}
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
    </div>
  );
}
