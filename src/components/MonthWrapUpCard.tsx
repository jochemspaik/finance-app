import { Link } from 'react-router-dom';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';

interface MonthWrapUpCardProps {
  month: string;
  uncategorizedCount: number;
}

function isLastThreeDays(): boolean {
  const now = new Date();
  const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  return now.getDate() > daysInMonth - 3;
}

function formatMonthName(month: string): string {
  const [year, m] = month.split('-');
  const date = new Date(parseInt(year), parseInt(m) - 1);
  return date.toLocaleDateString('nl-NL', { month: 'long' });
}

export function MonthWrapUpCard({ month, uncategorizedCount }: MonthWrapUpCardProps) {
  if (!isLastThreeDays()) {
    return null;
  }

  const monthName = formatMonthName(month);

  if (uncategorizedCount > 0) {
    // Last 3 days but still has uncategorized transactions
    return (
      <Card className="p-4 border-warning/20">
        <p className="text-[13px] font-medium mb-1">
          Nog {uncategorizedCount} transactie{uncategorizedCount !== 1 ? 's' : ''} categoriseren voor je {monthName} afsluit
        </p>
        <div className="flex gap-2 mt-3">
          <Button asChild size="sm" variant="secondary">
            <Link to="/transactions?uncategorized=true">Categoriseren</Link>
          </Button>
        </div>
      </Card>
    );
  }

  // Last 3 days + all categorized → gradient CTA
  return (
    <Card className="p-5 bg-positive/5 border-positive/20">
      <p className="text-[13px] font-medium mb-1">
        Alles is gecategoriseerd. Sluit {monthName} af en begin met een schone lei.
      </p>
      <Button asChild size="sm" className="mt-3">
        <Link to="/close">Maand afsluiten</Link>
      </Button>
    </Card>
  );
}
