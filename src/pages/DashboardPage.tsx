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

  useEffect(() => {
    fetch('/api/dashboard/months')
      .then(r => r.json())
      .then((m: string[]) => {
        setMonths(m);
        if (m.length > 0) setSelectedMonth(m[0]);
      });
  }, []);

  useEffect(() => {
    if (!selectedMonth) return;
    fetch(`/api/dashboard?month=${selectedMonth}`)
      .then(r => r.json())
      .then(setData);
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
    <div className="p-6">
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-2xl font-bold">Dashboard</h1>
        {months.length > 0 && (
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={monthIdx >= months.length - 1}
              onClick={() => setSelectedMonth(months[monthIdx + 1])}
            >
              &larr;
            </Button>
            <select
              className="text-sm border rounded px-3 py-1.5 bg-background"
              value={selectedMonth}
              onChange={e => setSelectedMonth(e.target.value)}
            >
              {months.map(m => (
                <option key={m} value={m}>{formatMonth(m)}</option>
              ))}
            </select>
            <Button
              variant="outline"
              size="sm"
              disabled={monthIdx <= 0}
              onClick={() => setSelectedMonth(months[monthIdx - 1])}
            >
              &rarr;
            </Button>
          </div>
        )}
      </div>

      {!data ? (
        <p className="text-muted-foreground">
          {months.length === 0 ? 'Geen data. Importeer eerst transacties.' : 'Laden...'}
        </p>
      ) : (
        <>
          <div className="grid grid-cols-3 gap-4 mb-6">
            <Card className="p-4">
              <p className="text-sm text-muted-foreground mb-1">Uitgaven</p>
              <p className="text-xl font-bold text-red-600">
                {formatEuro(data.totalExpenses)}
              </p>
            </Card>
            <Card className="p-4">
              <p className="text-sm text-muted-foreground mb-1">Inkomen</p>
              <p className="text-xl font-bold text-green-600">
                {formatEuro(data.totalIncome)}
              </p>
            </Card>
            <Card className="p-4">
              <p className="text-sm text-muted-foreground mb-1">Netto</p>
              <p className={`text-xl font-bold ${data.net >= 0 ? 'text-green-600' : 'text-red-600'}`}>
                {formatEuro(data.net)}
              </p>
            </Card>
          </div>

          {chartData.length > 0 && (
            <Card className="p-4">
              <h2 className="text-lg font-semibold mb-4">Uitgaven per categorie</h2>
              <ChartContainer config={chartConfig} className="h-[400px] w-full">
                <BarChart
                  data={chartData}
                  layout="vertical"
                  margin={{ left: 120, right: 40, top: 0, bottom: 0 }}
                >
                  <XAxis
                    type="number"
                    tickFormatter={(v: number) => formatEuroCompact(v * 100)}
                  />
                  <YAxis
                    type="category"
                    dataKey="name"
                    width={110}
                    tick={{ fontSize: 13 }}
                  />
                  <ChartTooltip
                    content={
                      <ChartTooltipContent
                        formatter={(value) => formatEuro(Number(value) * 100)}
                      />
                    }
                  />
                  <Bar dataKey="amount" radius={[0, 4, 4, 0]}>
                    {chartData.map((entry, index) => (
                      <Cell key={index} fill={entry.fill} />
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
