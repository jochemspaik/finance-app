import { useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { toast } from 'sonner';
import { parseCSV, detectFormat } from '@/lib/parsers';

interface ImportResult {
  imported: number;
  skipped: number;
  errors: Array<{ row: number; message: string }>;
}

export default function ImportPage() {
  const fileRef = useRef<HTMLInputElement>(null);
  const [loading, setLoading] = useState(false);
  const [lastResult, setLastResult] = useState<ImportResult | null>(null);

  async function handleImport() {
    const file = fileRef.current?.files?.[0];
    if (!file) {
      toast.error('Selecteer eerst een CSV-bestand');
      return;
    }

    setLoading(true);
    try {
      const text = await file.text();
      const format = detectFormat(text);
      const { transactions, errors: parseErrors } = parseCSV(text);

      if (parseErrors.length > 0) {
        toast.error(`${parseErrors.length} rij(en) konden niet worden geparsed`);
      }

      if (transactions.length === 0) {
        toast.warning('Geen transacties gevonden in het bestand');
        setLoading(false);
        return;
      }

      const sourceAccount = format === 'revolut' ? 'revolut-holdings' : 'bunq-prive';

      const res = await fetch('/api/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          transactions,
          filename: file.name,
          sourceFormat: format,
          sourceAccount,
        }),
      });

      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || 'Import mislukt');
      }

      const result: ImportResult = await res.json();
      setLastResult(result);

      if (result.imported > 0) {
        toast.success(`${result.imported} transactie(s) geïmporteerd`);
      } else {
        toast.info(`0 nieuw, ${result.skipped} overgeslagen (duplicaten)`);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Onbekende fout');
    } finally {
      setLoading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  return (
    <div className="p-6">
      <h1 className="text-2xl font-bold mb-4">Import</h1>

      <Card className="p-6 max-w-lg">
        <p className="text-muted-foreground mb-4">
          Importeer een CSV-export van Revolut of Bunq. Het formaat wordt automatisch herkend.
        </p>

        <div className="flex items-center gap-3">
          <input
            ref={fileRef}
            type="file"
            accept=".csv"
            className="text-sm file:mr-3 file:py-2 file:px-4 file:rounded-md file:border-0 file:text-sm file:font-medium file:bg-primary file:text-primary-foreground hover:file:bg-primary/90 file:cursor-pointer"
          />
          <Button onClick={handleImport} disabled={loading}>
            {loading ? 'Importeren...' : 'Importeer'}
          </Button>
        </div>

        {lastResult && (
          <div className="mt-4 text-sm space-y-1">
            <p className="text-green-600">{lastResult.imported} geïmporteerd</p>
            {lastResult.skipped > 0 && (
              <p className="text-muted-foreground">{lastResult.skipped} overgeslagen (duplicaten)</p>
            )}
            {lastResult.errors.length > 0 && (
              <p className="text-red-600">{lastResult.errors.length} fout(en)</p>
            )}
          </div>
        )}
      </Card>
    </div>
  );
}
