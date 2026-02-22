import { useEffect, useState } from 'react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from '@/components/ui/chart';
import { BarChart, Bar, XAxis, YAxis, Cell } from 'recharts';
import { formatEuro, formatEuroCompact } from '@/lib/format';

interface CategoryBreakdown {
  categoryId: number | null;
  name: string;
  color: string;
  totalCents: number;
  count: number;
}

interface DashboardData {
  totalExpenses: number;
  totalIncome: number;
  net: number;
  categoryBreakdown: CategoryBreakdown[];
}

export default function DashboardPage() {
  const [months, setMonths] = useState<string[]>([]);
  const [selectedMonth, setSelectedMonth] = useState<string>('');
  const [data, setData] = useState<DashboardData | null>(null);
  const [error, setError] = useState<string | null>(null);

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
  }, []);

  useEffect(() => {
    if (!selectedMonth) return;
    fetch(`/api/dashboard?month=${selectedMonth}`)
      .then(r => {
        if (!r.ok) throw new Error(`${r.status}`);
        return r.json();
      })
      .then(setData)
      .catch(() => setError('Dashboard data laden mislukt'));
  }, [selectedMonth]);

  const monthIdx = months.indexOf(selectedMonth);

  function formatMonth(m: string): string {
    const [year, month] = m.split('-');
    const date = new Date(parseInt(year), parseInt(month) - 1);
    return date.toLocaleDateString('nl-NL', { month: 'long', year: 'numeric' });
  }

  const chartData = data?.categoryBreakdown.map(c => ({
    name: c.name,
    amount: Math.abs(c.totalCents) / 100,
    fill: c.color,
  })) ?? [];

  const chartConfig: ChartConfig = {
    amount: { label: 'Bedrag' },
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
            </Card>
            <Card className="p-4 border-border/50">
              <p className="text-[11px] uppercase tracking-wider text-muted-foreground mb-1">Inkomen</p>
              <p className="text-lg font-semibold tabular-nums text-emerald-400">
                {formatEuro(data.totalIncome)}
              </p>
            </Card>
            <Card className="p-4 border-border/50">
              <p className="text-[11px] uppercase tracking-wider text-muted-foreground mb-1">Netto</p>
              <p className={`text-lg font-semibold tabular-nums ${data.net >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
                {formatEuro(data.net)}
              </p>
            </Card>
          </div>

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
        </>
      )}
    </div>
  );
}
