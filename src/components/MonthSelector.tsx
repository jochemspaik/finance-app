import { Button } from '@/components/ui/button';
import { formatMonth } from '@/lib/format';

interface MonthSelectorProps {
  months: string[];
  selectedMonth: string;
  onSelect: (month: string) => void;
}

export function MonthSelector({ months, selectedMonth, onSelect }: MonthSelectorProps) {
  const monthIdx = months.indexOf(selectedMonth);

  if (months.length === 0) return null;

  return (
    <div className="flex items-center gap-1">
      <Button
        variant="ghost"
        size="sm"
        className="h-7 w-7 p-0 rounded-lg"
        disabled={monthIdx >= months.length - 1}
        onClick={() => onSelect(months[monthIdx + 1])}
      >
        &larr;
      </Button>
      <select
        className="text-[13px] border border-border/50 rounded-lg px-2.5 py-1 bg-card text-foreground capitalize"
        value={selectedMonth}
        onChange={e => onSelect(e.target.value)}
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
        onClick={() => onSelect(months[monthIdx - 1])}
      >
        &rarr;
      </Button>
    </div>
  );
}
