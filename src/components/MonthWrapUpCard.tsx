import { Link } from 'react-router-dom';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';

interface MonthWrapUpCardProps {
  month: string;
  uncategorizedCount: number;
  onClose: () => void;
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

export function MonthWrapUpCard({ month, uncategorizedCount, onClose }: MonthWrapUpCardProps) {
  if (!isLastThreeDays()) {
    // Outside last 3 days: minimal link style
    return (
      <Card className="p-4 border-border/50 flex items-center justify-between">
        <p className="text-[13px] font-medium">Klaar met deze maand?</p>
        <Button asChild size="sm" className="rounded-lg text-[13px] h-7">
          <Link to="/close">Maandafsluiting</Link>
        </Button>
      </Card>
    );
  }

  const monthName = formatMonthName(month);

  if (uncategorizedCount > 0) {
    // Last 3 days but still has uncategorized transactions
    return (
      <Card className="p-4 border-border/50 border-amber-400/20">
        <p className="text-[13px] font-medium mb-1">
          Nog {uncategorizedCount} transactie{uncategorizedCount !== 1 ? 's' : ''} categoriseren voor je {monthName} afsluit
        </p>
        <div className="flex gap-2 mt-3">
          <Button asChild size="sm" variant="secondary" className="rounded-lg text-[13px] h-7">
            <Link to="/review">Categoriseren</Link>
          </Button>
        </div>
      </Card>
    );
  }

  // Last 3 days + all categorized → gradient CTA
  return (
    <Card className="p-5 border-emerald-500/20 bg-gradient-to-br from-emerald-500/10 to-blue-500/10">
      <p className="text-[13px] font-medium mb-1">
        Alles is gecategoriseerd. Sluit {monthName} af en begin met een schone lei.
      </p>
      <Button size="sm" className="rounded-lg text-[13px] h-7 mt-3" onClick={onClose}>
        Maand afsluiten
      </Button>
    </Card>
  );
}
