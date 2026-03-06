import { useEffect, useState } from 'react';

export function useMonths(account?: string) {
  const [months, setMonths] = useState<string[]>([]);
  const [selectedMonth, setSelectedMonth] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const q = account ? `?account=${account}` : '';
    fetch(`/api/dashboard/months${q}`)
      .then(r => {
        if (!r.ok) throw new Error(`${r.status}`);
        return r.json();
      })
      .then((m: string[]) => {
        setMonths(m);
        if (m.length > 0) setSelectedMonth(m[0]);
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [account]);

  return { months, selectedMonth, setSelectedMonth, loading };
}
