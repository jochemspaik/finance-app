import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import ImportPage from '@/pages/ImportPage';

// Mock react-router-dom's useNavigate
const mockNavigate = vi.fn();
vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual<typeof import('react-router-dom')>('react-router-dom');
  return { ...actual, useNavigate: () => mockNavigate };
});

// Mock parsers
vi.mock('@/lib/parsers', () => ({
  detectFormat: vi.fn((text: string) => {
    if (text.includes('REVOLUT')) return 'revolut';
    if (text.includes('BUNQ')) return 'bunq';
    throw new Error('Onbekend CSV-formaat');
  }),
  parseCSV: vi.fn((text: string) => {
    if (text.includes('EMPTY')) return { transactions: [], errors: [] };
    if (text.includes('PARSEERR'))
      return {
        transactions: [{ id: '1', amount: 100 }],
        errors: [{ row: 2, message: 'bad row' }],
      };
    return {
      transactions: [
        { id: '1', amount: 100 },
        { id: '2', amount: 200 },
      ],
      errors: [],
    };
  }),
}));

// Mock sonner toast
vi.mock('sonner', () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
    warning: vi.fn(),
    info: vi.fn(),
  },
}));

function renderImportPage() {
  return render(
    <MemoryRouter>
      <ImportPage />
    </MemoryRouter>,
  );
}

function createFile(name: string, content: string): File {
  return new File([content], name, { type: 'text/csv' });
}

function mockFetchSuccess(imported: number, skipped: number) {
  return vi.fn().mockResolvedValue({
    ok: true,
    json: async () => ({ imported, skipped, errors: [] }),
  });
}

function mockFetchError(message: string) {
  return vi.fn().mockResolvedValue({
    ok: false,
    json: async () => ({ error: message }),
  });
}

describe('ImportPage', () => {
  beforeEach(() => {
    mockNavigate.mockReset();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('drag & drop zone rendering', () => {
    it('renders the drop zone with instruction text', () => {
      renderImportPage();
      expect(
        screen.getByText(/sleep.*csv.*bestanden/i),
      ).toBeInTheDocument();
    });

    it('has a hidden file input that accepts multiple CSV files', () => {
      renderImportPage();
      const input = document.querySelector('input[type="file"]') as HTMLInputElement;
      expect(input).toBeTruthy();
      expect(input.accept).toBe('.csv');
      expect(input.multiple).toBe(true);
      // Hidden input (not visible but present in DOM)
      expect(input.className).toContain('hidden');
    });
  });

  describe('drag visual feedback', () => {
    it('adds visual feedback class when dragging over the drop zone', () => {
      renderImportPage();
      const dropZone = screen.getByTestId('drop-zone');

      fireEvent.dragEnter(dropZone, { dataTransfer: { types: ['Files'] } });
      expect(dropZone.className).toContain('border-primary');

      fireEvent.dragLeave(dropZone);
      expect(dropZone.className).not.toContain('border-primary');
    });
  });

  describe('sequential file processing', () => {
    it('processes multiple files and shows per-file results', async () => {
      const fetchMock = vi
        .fn()
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({ imported: 5, skipped: 1, errors: [] }),
        })
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({ imported: 3, skipped: 0, errors: [] }),
        });
      vi.stubGlobal('fetch', fetchMock);

      renderImportPage();
      const input = document.querySelector('input[type="file"]') as HTMLInputElement;

      const files = [
        createFile('revolut-jan.csv', 'REVOLUT,data'),
        createFile('bunq-jan.csv', 'BUNQ,data'),
      ];

      fireEvent.change(input, { target: { files } });

      await waitFor(() => {
        expect(screen.getByText(/revolut-jan\.csv/)).toBeInTheDocument();
        expect(screen.getByText(/bunq-jan\.csv/)).toBeInTheDocument();
      });

      // Both files show success
      await waitFor(() => {
        expect(screen.getByText(/5 ge.mporteerd/)).toBeInTheDocument();
        expect(screen.getByText(/3 ge.mporteerd/)).toBeInTheDocument();
      });

      expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it('shows error for a failed file without breaking the batch', async () => {
      const fetchMock = vi
        .fn()
        .mockResolvedValueOnce({
          ok: false,
          json: async () => ({ error: 'Server error' }),
        })
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({ imported: 3, skipped: 0, errors: [] }),
        });
      vi.stubGlobal('fetch', fetchMock);

      renderImportPage();
      const input = document.querySelector('input[type="file"]') as HTMLInputElement;

      const files = [
        createFile('bad-file.csv', 'REVOLUT,data'),
        createFile('good-file.csv', 'BUNQ,data'),
      ];

      fireEvent.change(input, { target: { files } });

      await waitFor(() => {
        // Failed file shows error
        expect(screen.getByText(/bad-file\.csv/)).toBeInTheDocument();
        expect(screen.getByText(/Server error/)).toBeInTheDocument();
        // Good file still processed
        expect(screen.getByText(/good-file\.csv/)).toBeInTheDocument();
        expect(screen.getByText(/3 ge.mporteerd/)).toBeInTheDocument();
      });
    });

    it('handles detectFormat throwing for an unknown format', async () => {
      const fetchMock = mockFetchSuccess(2, 0);
      vi.stubGlobal('fetch', fetchMock);

      renderImportPage();
      const input = document.querySelector('input[type="file"]') as HTMLInputElement;

      const files = [
        createFile('unknown.csv', 'UNKNOWN,format'),
        createFile('good.csv', 'REVOLUT,data'),
      ];

      fireEvent.change(input, { target: { files } });

      await waitFor(() => {
        expect(screen.getByText(/unknown\.csv/)).toBeInTheDocument();
        expect(screen.getByText(/Onbekend CSV-formaat/)).toBeInTheDocument();
        expect(screen.getByText(/good\.csv/)).toBeInTheDocument();
      });

      // Only the good file should have triggered a fetch
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });
  });

  describe('post-import AI button', () => {
    it('shows "Categoriseer met AI" button when at least 1 transaction was imported', async () => {
      vi.stubGlobal('fetch', mockFetchSuccess(5, 0));

      renderImportPage();
      const input = document.querySelector('input[type="file"]') as HTMLInputElement;

      fireEvent.change(input, { target: { files: [createFile('test.csv', 'REVOLUT,data')] } });

      await waitFor(() => {
        expect(screen.getByRole('button', { name: /categoriseer met ai/i })).toBeInTheDocument();
      });
    });

    it('does NOT show the AI button when 0 transactions were imported', async () => {
      vi.stubGlobal('fetch', mockFetchSuccess(0, 5));

      renderImportPage();
      const input = document.querySelector('input[type="file"]') as HTMLInputElement;

      fireEvent.change(input, { target: { files: [createFile('test.csv', 'REVOLUT,data')] } });

      await waitFor(() => {
        expect(screen.getByText(/test\.csv/)).toBeInTheDocument();
      });

      expect(screen.queryByRole('button', { name: /categoriseer met ai/i })).not.toBeInTheDocument();
    });

    it('navigates to /review when the AI button is clicked', async () => {
      vi.stubGlobal('fetch', mockFetchSuccess(5, 0));

      renderImportPage();
      const input = document.querySelector('input[type="file"]') as HTMLInputElement;

      fireEvent.change(input, { target: { files: [createFile('test.csv', 'REVOLUT,data')] } });

      await waitFor(() => {
        expect(screen.getByRole('button', { name: /categoriseer met ai/i })).toBeInTheDocument();
      });

      fireEvent.click(screen.getByRole('button', { name: /categoriseer met ai/i }));
      expect(mockNavigate).toHaveBeenCalledWith('/review');
    });
  });
});
