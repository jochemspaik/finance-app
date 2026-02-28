import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { toast } from 'sonner';
import ReviewPage, { extractCounterparty, _resetCache } from '@/pages/ReviewPage';

// Mock react-router-dom's useNavigate
const mockNavigate = vi.fn();
vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual<typeof import('react-router-dom')>('react-router-dom');
  return { ...actual, useNavigate: () => mockNavigate };
});

// Mock sonner toast — keep reference so we can inspect calls
vi.mock('sonner', () => ({
  toast: Object.assign(vi.fn(), {
    success: vi.fn(),
    error: vi.fn(),
    warning: vi.fn(),
    info: vi.fn(),
  }),
}));

// JSDOM doesn't implement scrollIntoView
Element.prototype.scrollIntoView = vi.fn();

// --- Test data ---

const CATEGORIES = [
  { id: 1, name: 'Vervoer', color: '#3b82f6' },
  { id: 2, name: 'Boodschappen', color: '#f59e0b' },
];

function makeSuggestion(overrides: Partial<{
  transactionId: number;
  date: string;
  description: string;
  amountCents: number;
  suggestedCategoryId: number | null;
  suggestedCategoryName: string | null;
}> = {}) {
  return {
    transactionId: 1,
    date: '2026-02-15',
    description: 'SWAPFIETS BY BUCKAROO - /IVSB/NL001',
    amountCents: -1499,
    suggestedCategoryId: 1,
    suggestedCategoryName: 'Vervoer',
    ...overrides,
  };
}

// --- extractCounterparty unit tests ---

describe('extractCounterparty', () => {
  it('extracts name before " - " separator', () => {
    expect(extractCounterparty('SWAPFIETS BY BUCKAROO - /IVSB/NL001')).toBe('swapfiets by buckaroo');
  });

  it('returns full description lowercased when no separator', () => {
    expect(extractCounterparty('iDEAL betaling')).toBe('ideal betaling');
  });

  it('handles multiple separators (takes first part only)', () => {
    expect(extractCounterparty('Jumbo - Store 123 - Amsterdam')).toBe('jumbo');
  });

  it('trims whitespace', () => {
    expect(extractCounterparty('  Albert Heijn  -  Betaling  ')).toBe('albert heijn');
  });

  it('handles empty string', () => {
    expect(extractCounterparty('')).toBe('');
  });
});

// --- Bulk-confirm integration tests ---

describe('ReviewPage bulk-confirm', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    _resetCache();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  function mockFetch(suggestions: ReturnType<typeof makeSuggestion>[]) {
    return vi.fn().mockImplementation((url: string, opts?: RequestInit) => {
      if (url.includes('/api/categorize/ai') && opts?.method === 'POST') {
        return Promise.resolve({
          ok: true,
          json: async () => ({ suggestions }),
        });
      }
      if (url.includes('/api/categories') && (!opts || opts.method !== 'POST')) {
        return Promise.resolve({
          ok: true,
          json: async () => CATEGORIES,
        });
      }
      return Promise.resolve({ ok: false, json: async () => ({}) });
    });
  }

  async function renderAndWait(suggestions: ReturnType<typeof makeSuggestion>[]) {
    const fetchMock = mockFetch(suggestions);
    vi.stubGlobal('fetch', fetchMock);

    render(
      <MemoryRouter>
        <ReviewPage />
      </MemoryRouter>,
    );

    // Wait for data to load (subtitle only appears in loaded state)
    await waitFor(() => {
      expect(screen.queryByText(/Controleer de AI/)).toBeInTheDocument();
    });

    return fetchMock;
  }

  it('shows toast with similar count when confirming a transaction with matches', async () => {
    const suggestions = [
      makeSuggestion({ transactionId: 1, description: 'SWAPFIETS BY BUCKAROO - /IVSB/001' }),
      makeSuggestion({ transactionId: 2, description: 'SWAPFIETS BY BUCKAROO - /IVSB/002' }),
      makeSuggestion({ transactionId: 3, description: 'SWAPFIETS BY BUCKAROO - /IVSB/003' }),
      makeSuggestion({ transactionId: 4, description: 'Albert Heijn - PIN', suggestedCategoryId: 2 }),
    ];

    await renderAndWait(suggestions);

    // Click "Bevestig" on the first SWAPFIETS transaction
    const confirmButtons = screen.getAllByRole('button', { name: /bevestig/i });
    expect(confirmButtons.length).toBe(4); // one per suggestion

    fireEvent.click(confirmButtons[0]);

    // toast() should have been called with a message about 2 similar transactions
    expect(toast).toHaveBeenCalledWith(
      expect.stringContaining('2'),
      expect.objectContaining({
        action: expect.anything(),
        cancel: expect.anything(),
      }),
    );
  });

  it('does NOT show toast when no similar transactions exist', async () => {
    const suggestions = [
      makeSuggestion({ transactionId: 1, description: 'SWAPFIETS BY BUCKAROO - /IVSB/001' }),
      makeSuggestion({ transactionId: 2, description: 'Albert Heijn - PIN', suggestedCategoryId: 2 }),
      makeSuggestion({ transactionId: 3, description: 'Jumbo - Contactloos', suggestedCategoryId: 2 }),
    ];

    await renderAndWait(suggestions);

    const confirmButtons = screen.getAllByRole('button', { name: /bevestig/i });
    fireEvent.click(confirmButtons[0]);

    // toast() should NOT have been called (only singleton, no similar found)
    expect(toast).not.toHaveBeenCalled();
  });

  it('does NOT show toast when counterparty is shorter than 3 chars', async () => {
    const suggestions = [
      makeSuggestion({ transactionId: 1, description: 'NS - Trein' }),
      makeSuggestion({ transactionId: 2, description: 'NS - Abonnement' }),
      makeSuggestion({ transactionId: 3, description: 'NS - Supplement' }),
    ];

    await renderAndWait(suggestions);

    const confirmButtons = screen.getAllByRole('button', { name: /bevestig/i });
    fireEvent.click(confirmButtons[0]);

    expect(toast).not.toHaveBeenCalled();
  });
});
