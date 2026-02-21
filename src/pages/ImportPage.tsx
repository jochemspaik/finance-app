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
    <div className="p-6 pt-8">
      <h1 className="text-lg font-semibold tracking-tight mb-1">Import</h1>
      <p className="text-[13px] text-muted-foreground mb-6">
        Upload een CSV-export van Revolut of Bunq.
      </p>

      <Card className="p-5 max-w-md border-border/50">
        <div className="space-y-4">
          <input
            ref={fileRef}
            type="file"
            accept=".csv"
            className="w-full text-[13px] text-muted-foreground file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:text-[13px] file:font-medium file:bg-accent file:text-foreground hover:file:bg-accent/80 file:cursor-pointer file:transition-colors"
          />
          <Button
            onClick={handleImport}
            disabled={loading}
            size="sm"
            className="w-full rounded-lg"
          >
            {loading ? 'Importeren...' : 'Importeer CSV'}
          </Button>
        </div>

        {lastResult && (
          <div className="mt-4 pt-4 border-t border-border/50 text-[13px] space-y-1">
            <p className="text-emerald-400">{lastResult.imported} geïmporteerd</p>
            {lastResult.skipped > 0 && (
              <p className="text-muted-foreground">{lastResult.skipped} overgeslagen</p>
            )}
            {lastResult.errors.length > 0 && (
              <p className="text-red-400">{lastResult.errors.length} fout(en)</p>
            )}
          </div>
        )}
      </Card>
    </div>
  );
}
