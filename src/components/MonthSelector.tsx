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
        className="h-9 w-9 p-0"
        disabled={monthIdx >= months.length - 1}
        onClick={() => onSelect(months[monthIdx + 1])}
        aria-label="Vorige maand"
      >
        &larr;
      </Button>
      <select
        className="input-base py-1 capitalize"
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
        className="h-9 w-9 p-0"
        disabled={monthIdx <= 0}
        onClick={() => onSelect(months[monthIdx - 1])}
        aria-label="Volgende maand"
      >
        &rarr;
      </Button>
    </div>
  );
}
