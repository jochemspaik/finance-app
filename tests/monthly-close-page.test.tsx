import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import MonthlyClosePage from '@/pages/MonthlyClosePage';

// Mock sonner toast
vi.mock('sonner', () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
    warning: vi.fn(),
    info: vi.fn(),
  },
}));

const MONTHS = ['2026-02', '2026-01', '2025-12'];

const COCKPIT_DATA = {
  income: 403400,
  fixedExpenses: -350800,
  variableExpenses: -31000,
  budget: 52600,
  remaining: 21600,
  uncategorizedCount: 0,
};

const GOALS = [
  { id: 1, name: 'Lopende rekening', type: 'buffer', targetCents: null, currentCents: 28000, monthlyTargetCents: null, monthlyPaymentCents: null, interestRate: null, priority: 0, icon: null },
  { id: 2, name: 'DUO schuld', type: 'debt', targetCents: -4336000, currentCents: 4336000, monthlyTargetCents: null, monthlyPaymentCents: 10000, interestRate: 0, priority: 1, icon: null },
  { id: 3, name: 'Noodfonds', type: 'saving', targetCents: 500000, currentCents: 0, monthlyTargetCents: null, monthlyPaymentCents: null, interestRate: null, priority: 2, icon: null },
];

const PLAN_NULL = null;

const PLAN_CLOSED = {
  id: 1,
  month: '2026-02',
  plannedVariableBudgetCents: 52600,
  notes: 'test',
  closedAt: '2026-02-28T12:00:00Z',
};

function mockFetchResponses(overrides: Record<string, unknown> = {}) {
  const responses: Record<string, unknown> = {
    '/api/dashboard/months': MONTHS,
    '/api/goals': GOALS,
    '/api/cockpit?month=2026-02': COCKPIT_DATA,
    '/api/monthly-plan?month=2026-02': overrides.plan !== undefined ? overrides.plan : PLAN_NULL,
    ...overrides,
  };

  return vi.fn().mockImplementation((url: string, opts?: RequestInit) => {
    // Handle POST /api/monthly-close
    if (opts?.method === 'POST' && url === '/api/monthly-close') {
      return Promise.resolve({
        ok: true,
        json: async () => ({ plan: PLAN_CLOSED, snapshots: GOALS.map(g => ({ id: g.id, goalId: g.id, month: '2026-02', amountCents: g.currentCents, createdAt: '2026-02-28T12:00:00Z' })) }),
      });
    }

    // Match GET requests
    for (const [path, data] of Object.entries(responses)) {
      if (url === path || url.startsWith(path)) {
        return Promise.resolve({
          ok: true,
          json: async () => data,
        });
      }
    }

    return Promise.resolve({ ok: false, json: async () => ({ error: 'not found' }) });
  });
}

function renderPage() {
  return render(
    <MemoryRouter>
      <MonthlyClosePage />
    </MemoryRouter>,
  );
}

describe('MonthlyClosePage', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', mockFetchResponses());
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  // --- Rendering and data loading ---

  it('renders the page title', async () => {
    renderPage();
    await waitFor(() => {
      expect(screen.getByText('Maandafsluiting')).toBeInTheDocument();
    });
  });

  it('shows the formatted month subtitle', async () => {
    renderPage();
    await waitFor(() => {
      const subtitle = screen.getAllByText(/februari 2026/i);
      // Should appear in both subtitle <p> and <option>, confirm at least the subtitle exists
      expect(subtitle.length).toBeGreaterThanOrEqual(1);
      expect(subtitle[0].tagName).toBe('P');
    });
  });

  it('renders the summary card with cockpit data', async () => {
    renderPage();
    await waitFor(() => {
      expect(screen.getByText('Samenvatting')).toBeInTheDocument();
    });
    // Income, expenses, remaining should be visible
    expect(screen.getByText('Inkomen')).toBeInTheDocument();
    expect(screen.getByText('Vaste lasten')).toBeInTheDocument();
    expect(screen.getByText('Variabel')).toBeInTheDocument();
    expect(screen.getByText('Over')).toBeInTheDocument();
  });

  it('renders goal standing inputs pre-populated with current values', async () => {
    renderPage();
    await waitFor(() => {
      expect(screen.getByText('Standen bijwerken')).toBeInTheDocument();
    });

    // Each goal name should appear
    expect(screen.getByText('Lopende rekening')).toBeInTheDocument();
    expect(screen.getByText('DUO schuld')).toBeInTheDocument();
    expect(screen.getByText('Noodfonds')).toBeInTheDocument();

    // Inputs should be pre-populated with currentCents / 100
    const inputs = screen.getAllByRole('spinbutton');
    // First 3 are goal inputs
    expect(inputs[0]).toHaveValue(280); // 28000 / 100
    expect(inputs[1]).toHaveValue(43360); // 4336000 / 100
    expect(inputs[2]).toHaveValue(0); // 0 / 100
  });

  it('shows "(was X)" labels for each goal', async () => {
    renderPage();
    await waitFor(() => {
      expect(screen.getByText('Standen bijwerken')).toBeInTheDocument();
    });

    // The "(was ...)" spans contain child text nodes, so use a function matcher
    const wasLabels = screen.getAllByText((_content, element) =>
      element?.tagName === 'SPAN' && element.textContent?.startsWith('(was') === true
    );
    expect(wasLabels).toHaveLength(3);
  });

  // --- Next month section ---

  it('renders the next month section with budget input', async () => {
    renderPage();
    await waitFor(() => {
      expect(screen.getByText('Volgende maand')).toBeInTheDocument();
    });

    // Budget input pre-populated with cockpit budget / 100
    const budgetInput = screen.getByLabelText('Variabel budget');
    expect(budgetInput).toHaveValue('526'); // 52600 / 100, text input with comma format
  });

  it('renders the notes textarea', async () => {
    renderPage();
    await waitFor(() => {
      expect(screen.getByLabelText('Notities')).toBeInTheDocument();
    });
  });

  // --- Month navigation ---

  it('renders month navigation buttons', async () => {
    renderPage();
    await waitFor(() => {
      expect(screen.getByRole('combobox')).toBeInTheDocument();
    });

    // Should have left and right navigation buttons
    const prevButton = screen.getByRole('button', { name: /←/ });
    const nextButton = screen.getByRole('button', { name: /→/ });
    expect(prevButton).toBeInTheDocument();
    expect(nextButton).toBeInTheDocument();
  });

  // --- Close action ---

  it('has a close button', async () => {
    renderPage();
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Maand afsluiten' })).toBeInTheDocument();
    });
  });

  it('sends POST to /api/monthly-close on submit', async () => {
    const fetchMock = mockFetchResponses();
    vi.stubGlobal('fetch', fetchMock);
    renderPage();

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Maand afsluiten' })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Maand afsluiten' }));

    await waitFor(() => {
      const postCall = fetchMock.mock.calls.find(
        (call: unknown[]) => call[1]?.method === 'POST'
      );
      expect(postCall).toBeTruthy();
      expect(postCall![0]).toBe('/api/monthly-close');

      const body = JSON.parse(postCall![1].body);
      expect(body.month).toBe('2026-02');
      expect(body.goalStandings).toHaveLength(3);
      expect(body.goalStandings[0]).toEqual({ goalId: 1, amountCents: 28000 });
    });
  });

  it('shows success message after closing', async () => {
    renderPage();

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Maand afsluiten' })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Maand afsluiten' }));

    await waitFor(() => {
      expect(screen.getByText(/afgesloten/i)).toBeInTheDocument();
    });
  });

  it('shows link back to cockpit after closing', async () => {
    renderPage();

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Maand afsluiten' })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Maand afsluiten' }));

    await waitFor(() => {
      expect(screen.getByText('Terug naar cockpit')).toBeInTheDocument();
    });
  });

  // --- Already closed month ---

  it('shows notice when month is already closed', async () => {
    vi.stubGlobal('fetch', mockFetchResponses({ plan: PLAN_CLOSED }));
    renderPage();

    await waitFor(() => {
      expect(screen.getByText(/al afgesloten/i)).toBeInTheDocument();
    });
  });

  // --- Editing standings ---

  it('allows editing goal standing inputs', async () => {
    renderPage();

    await waitFor(() => {
      expect(screen.getByText('Standen bijwerken')).toBeInTheDocument();
    });

    const inputs = screen.getAllByRole('spinbutton');
    fireEvent.change(inputs[0], { target: { value: '300' } });
    expect(inputs[0]).toHaveValue(300);
  });

  // --- Loading state ---

  it('shows loading state initially', () => {
    renderPage();
    expect(screen.getByText('Laden...')).toBeInTheDocument();
  });
});
