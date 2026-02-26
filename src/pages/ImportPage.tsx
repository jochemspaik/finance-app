import { useRef, useState, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { toast } from 'sonner';
import { parseCSV, detectFormat } from '@/lib/parsers';

interface ImportResult {
  imported: number;
  skipped: number;
  errors: Array<{ row: number; message: string }>;
}

interface FileResult {
  filename: string;
  status: 'success' | 'error';
  imported?: number;
  skipped?: number;
  error?: string;
}

export default function ImportPage() {
  const fileRef = useRef<HTMLInputElement>(null);
  const navigate = useNavigate();
  const [loading, setLoading] = useState(false);
  const [currentFile, setCurrentFile] = useState<string | null>(null);
  const [results, setResults] = useState<FileResult[]>([]);
  const [dragging, setDragging] = useState(false);

  async function processFile(file: File): Promise<FileResult> {
    try {
      const text = await file.text();
      const format = detectFormat(text);
      const { transactions, errors: parseErrors } = parseCSV(text);

      if (parseErrors.length > 0) {
        toast.error(`${file.name}: ${parseErrors.length} rij(en) konden niet worden geparsed`);
      }

      if (transactions.length === 0) {
        return { filename: file.name, status: 'success', imported: 0, skipped: 0 };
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
        const errBody = await res.text();
        let message = 'Import mislukt';
        try {
          const err = JSON.parse(errBody);
          message = err.error || message;
        } catch {
          message = errBody || `Server error (${res.status})`;
        }
        throw new Error(message);
      }

      const resBody = await res.text();
      if (!resBody) {
        throw new Error('Server gaf een leeg antwoord');
      }
      const result: ImportResult = JSON.parse(resBody);
      return {
        filename: file.name,
        status: 'success',
        imported: result.imported,
        skipped: result.skipped,
      };
    } catch (err) {
      return {
        filename: file.name,
        status: 'error',
        error: err instanceof Error ? err.message : 'Onbekende fout',
      };
    }
  }

  async function handleFiles(files: FileList | File[]) {
    const fileArray = Array.from(files);
    if (fileArray.length === 0) return;

    setLoading(true);
    setResults([]);

    for (const file of fileArray) {
      setCurrentFile(file.name);
      const result = await processFile(file);
      setResults(prev => [...prev, result]);
    }

    setCurrentFile(null);
    setLoading(false);
    if (fileRef.current) fileRef.current.value = '';
  }

  const handleDragEnter = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragging(true);
  }, []);

  const handleDragLeave = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragging(false);
  }, []);

  const handleDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
  }, []);

  const handleDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragging(false);
    if (e.dataTransfer.files.length > 0) {
      handleFiles(e.dataTransfer.files);
    }
  }, []);

  function handleInputChange(e: React.ChangeEvent<HTMLInputElement>) {
    if (e.target.files && e.target.files.length > 0) {
      handleFiles(e.target.files);
    }
  }

  const totalImported = results.reduce((sum, r) => sum + (r.imported ?? 0), 0);

  return (
    <div className="p-6 pt-8">
      <h1 className="text-lg font-semibold tracking-tight mb-1">Import</h1>
      <p className="text-[13px] text-muted-foreground mb-6">
        Upload een CSV-export van Revolut of Bunq.
      </p>

      <Card className="p-5 max-w-md border-border/50">
        <div
          data-testid="drop-zone"
          onClick={() => fileRef.current?.click()}
          onDragEnter={handleDragEnter}
          onDragLeave={handleDragLeave}
          onDragOver={handleDragOver}
          onDrop={handleDrop}
          className={`border-2 border-dashed rounded-xl p-8 text-center cursor-pointer transition-colors ${
            dragging
              ? 'border-primary bg-primary/5'
              : 'border-border/50 hover:border-border'
          }`}
        >
          <p className="text-[13px] text-muted-foreground">
            Sleep CSV-bestanden hierheen
          </p>
          <p className="text-[13px] text-muted-foreground mt-1">
            of klik om te selecteren
          </p>
        </div>

        <input
          ref={fileRef}
          type="file"
          accept=".csv"
          multiple
          onChange={handleInputChange}
          className="hidden"
        />

        {loading && currentFile && (
          <p className="mt-4 text-[13px] text-muted-foreground">
            Importeren: {currentFile}...
          </p>
        )}

        {results.length > 0 && (
          <div className="mt-4 pt-4 border-t border-border/50 space-y-2">
            {results.map((r) => (
              <div key={r.filename} className="flex items-start gap-2 text-[13px]">
                {r.status === 'success' ? (
                  <>
                    <span className="text-emerald-400 shrink-0">&#10003;</span>
                    <div>
                      <span className="text-foreground">{r.filename}</span>
                      <span className="text-muted-foreground ml-2">
                        {r.imported} ge&iuml;mporteerd
                        {(r.skipped ?? 0) > 0 && `, ${r.skipped} overgeslagen`}
                      </span>
                    </div>
                  </>
                ) : (
                  <>
                    <span className="text-red-400 shrink-0">&#10007;</span>
                    <div>
                      <span className="text-foreground">{r.filename}</span>
                      <span className="text-red-400 ml-2">{r.error}</span>
                    </div>
                  </>
                )}
              </div>
            ))}
          </div>
        )}

        {!loading && totalImported > 0 && (
          <Button
            onClick={() => navigate('/review')}
            size="sm"
            className="w-full rounded-lg mt-4"
          >
            Categoriseer met AI
          </Button>
        )}
      </Card>
    </div>
  );
}
