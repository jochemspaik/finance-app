import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import CockpitPage from '@/pages/CockpitPage';

// --- Test data ---

const MONTHS = ['2026-02', '2026-01', '2025-12'];

const COCKPIT_FEB = {
  income: 403400,
  fixedExpenses: -350800,
  variableExpenses: -31000,
  budget: 52600,
  remaining: 21600,
  uncategorizedCount: 3,
};

const GOALS = [
  {
    id: 1,
    name: 'Lopende rekening',
    type: 'buffer',
    targetCents: 100000,
    currentCents: 28000,
    monthlyTargetCents: null,
    monthlyPaymentCents: null,
    interestRate: null,
    priority: 1,
    icon: null,
    createdAt: '2025-01-01',
  },
  {
    id: 2,
    name: 'DUO schuld',
    type: 'debt',
    targetCents: null,
    currentCents: 4336000,
    monthlyTargetCents: null,
    monthlyPaymentCents: 40400,
    interestRate: 0.46,
    priority: 2,
    icon: null,
    createdAt: '2025-01-01',
  },
  {
    id: 3,
    name: 'Pensioen',
    type: 'pension',
    targetCents: null,
    currentCents: 0,
    monthlyTargetCents: 96000,
    monthlyPaymentCents: null,
    interestRate: null,
    priority: 3,
    icon: null,
    createdAt: '2025-01-01',
  },
  {
    id: 4,
    name: 'Crypto (Bitvavo)',
    type: 'investment',
    targetCents: null,
    currentCents: 128400,
    monthlyTargetCents: null,
    monthlyPaymentCents: null,
    interestRate: null,
    priority: 4,
    icon: null,
    createdAt: '2025-01-01',
  },
  {
    id: 5,
    name: 'Sparen Maya',
    type: 'saving',
    targetCents: null,
    currentCents: 30000,
    monthlyTargetCents: null,
    monthlyPaymentCents: 10000,
    interestRate: null,
    priority: 5,
    icon: null,
    createdAt: '2025-01-01',
  },
];

const CATEGORIES = [
  { id: 1, name: 'Wonen', color: '#ef4444', isFixed: 1 },
  { id: 2, name: 'Boodschappen', color: '#f59e0b', isFixed: 0 },
  { id: 3, name: 'Transfer', color: '#6b7280', isFixed: 0 },
  { id: 4, name: 'Inkomen', color: '#22c55e', isFixed: 0 },
];

// --- Helpers ---

function mockFetch(overrides?: {
  months?: string[];
  cockpit?: Record<string, unknown>;
  goals?: Record<string, unknown>[];
  categories?: Record<string, unknown>[];
}) {
  const months = overrides?.months ?? MONTHS;
  const cockpit = overrides?.cockpit ?? COCKPIT_FEB;
  const goals = overrides?.goals ?? GOALS;
  const categories = overrides?.categories ?? CATEGORIES;

  return vi.fn().mockImplementation((url: string) => {
    if (url.includes('/api/dashboard/months')) {
      return Promise.resolve({ ok: true, json: async () => months });
    }
    if (url.includes('/api/cockpit')) {
      return Promise.resolve({ ok: true, json: async () => cockpit });
    }
    if (url.includes('/api/categories')) {
      return Promise.resolve({ ok: true, json: async () => categories });
    }
    if (url.includes('/api/goals')) {
      return Promise.resolve({ ok: true, json: async () => goals });
    }
    return Promise.resolve({ ok: false, json: async () => ({ error: 'unknown' }) });
  });
}

function renderCockpitPage() {
  return render(
    <MemoryRouter>
      <CockpitPage />
    </MemoryRouter>,
  );
}

// --- Tests ---

describe('CockpitPage', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', mockFetch());
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('data fetching', () => {
    it('fetches months, cockpit data, and goals on mount', async () => {
      const fetchMock = mockFetch();
      vi.stubGlobal('fetch', fetchMock);
      renderCockpitPage();

      await waitFor(() => {
        const urls = fetchMock.mock.calls.map((c: [string]) => c[0]);
        expect(urls.some((u: string) => u.includes('/api/dashboard/months'))).toBe(true);
        expect(urls.some((u: string) => u.includes('/api/cockpit'))).toBe(true);
        expect(urls.some((u: string) => u.includes('/api/goals'))).toBe(true);
      });
    });

    it('shows loading state before data arrives', () => {
      // Never-resolving fetch to keep loading
      vi.stubGlobal('fetch', vi.fn().mockReturnValue(new Promise(() => {})));
      renderCockpitPage();
      expect(screen.getByText('Laden...')).toBeInTheDocument();
    });

    it('shows error message when fetch fails', async () => {
      vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('network')));
      renderCockpitPage();
      await waitFor(() => {
        expect(screen.getByText(/verbinding/i)).toBeInTheDocument();
      });
    });
  });

  describe('always shows latest month', () => {
    it('auto-selects the latest month without a selector UI', async () => {
      renderCockpitPage();
      await waitFor(() => {
        expect(screen.getByText(/nog te besteden/i)).toBeInTheDocument();
      });

      // MonthSelector UI is removed — cockpit always shows months[0]
      expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
      // The formatted month subtitle should still appear
      expect(screen.getByText(/februari 2026/i)).toBeInTheDocument();
    });
  });

  describe('hero section - nog te besteden', () => {
    it('displays the remaining budget amount', async () => {
      renderCockpitPage();
      await waitFor(() => {
        // 21600 cents = 216.00 euro
        expect(screen.getByText(/216,00/)).toBeInTheDocument();
      });
    });

    it('displays "Nog te besteden" label', async () => {
      renderCockpitPage();
      await waitFor(() => {
        expect(screen.getByText(/nog te besteden/i)).toBeInTheDocument();
      });
    });

    it('displays the total variable budget', async () => {
      renderCockpitPage();
      await waitFor(() => {
        // 52600 cents = 526.00 euro
        expect(screen.getByText(/526,00/)).toBeInTheDocument();
      });
    });

    it('renders a progress bar with today marker', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      vi.setSystemTime(new Date(2026, 1, 14, 14, 0));
      renderCockpitPage();
      await waitFor(() => {
        expect(screen.getByTestId('budget-progress')).toBeInTheDocument();
        const marker = screen.getByTestId('today-marker');
        // Feb 14 of 28 days = 50%
        expect(marker.style.left).toBe('50%');
      });
      vi.useRealTimers();
    });

    it('progress bar shows spent percentage (not remaining)', async () => {
      renderCockpitPage();
      await waitFor(() => {
        const bar = screen.getByTestId('budget-progress-fill');
        // Spent = budget - remaining = 52600 - 21600 = 31000
        // Percentage = 31000 / 52600 * 100 = ~58.9%
        const width = bar.style.width;
        const pct = parseFloat(width);
        expect(pct).toBeGreaterThan(55);
        expect(pct).toBeLessThan(62);
      });
    });

    it('progress bar is green when spending is on pace', async () => {
      // Feb 20 of 28 days → paceRatio = 0.714
      // variableExpenses = -31000, budget = 52600 → spentRatio = 0.589 ≤ 0.714 → green
      vi.useFakeTimers({ shouldAdvanceTime: true });
      vi.setSystemTime(new Date(2026, 1, 20, 14, 0));
      renderCockpitPage();
      await waitFor(() => {
        const bar = screen.getByTestId('budget-progress-fill');
        expect(bar.style.backgroundColor).toBe('rgb(52, 211, 153)'); // #34d399
      });
      vi.useRealTimers();
    });

    it('progress bar is yellow when slightly ahead of pace', async () => {
      // Feb 20 of 28 days → paceRatio = 0.714, 1.2x = 0.857
      // variableExpenses = -40000, budget = 52600 → spentRatio = 0.760 → yellow
      vi.useFakeTimers({ shouldAdvanceTime: true });
      vi.setSystemTime(new Date(2026, 1, 20, 14, 0));
      vi.stubGlobal('fetch', mockFetch({
        cockpit: { ...COCKPIT_FEB, variableExpenses: -40000, remaining: 12600, budget: 52600 },
      }));
      renderCockpitPage();
      await waitFor(() => {
        const bar = screen.getByTestId('budget-progress-fill');
        expect(bar.style.backgroundColor).toBe('rgb(250, 204, 21)'); // #facc15
      });
      vi.useRealTimers();
    });

    it('progress bar is red when over pace', async () => {
      // Feb 20 of 28 days → paceRatio = 0.714, 1.2x = 0.857
      // variableExpenses = -48000, budget = 52600 → spentRatio = 0.912 → red
      vi.useFakeTimers({ shouldAdvanceTime: true });
      vi.setSystemTime(new Date(2026, 1, 20, 14, 0));
      vi.stubGlobal('fetch', mockFetch({
        cockpit: { ...COCKPIT_FEB, variableExpenses: -48000, remaining: 4600, budget: 52600 },
      }));
      renderCockpitPage();
      await waitFor(() => {
        const bar = screen.getByTestId('budget-progress-fill');
        expect(bar.style.backgroundColor).toBe('rgb(244, 63, 94)'); // #f43f5e
      });
      vi.useRealTimers();
    });

    it('shows "Budget overschreden" with red amount when remaining is negative', async () => {
      vi.stubGlobal('fetch', mockFetch({
        cockpit: { ...COCKPIT_FEB, remaining: -15000, budget: 52600 },
      }));
      renderCockpitPage();
      await waitFor(() => {
        expect(screen.getByText(/budget overschreden/i)).toBeInTheDocument();
        // Should show the absolute value: 15000 cents = 150,00
        expect(screen.getByText(/150,00/)).toBeInTheDocument();
        // Should NOT show "Nog te besteden"
        expect(screen.queryByText(/nog te besteden/i)).not.toBeInTheDocument();
      });
    });
  });

  describe('breakdown section', () => {
    it('displays income', async () => {
      renderCockpitPage();
      await waitFor(() => {
        expect(screen.getByText('Inkomen')).toBeInTheDocument();
        // 403400 cents = 4.034,00
        expect(screen.getByText(/4\.034,00/)).toBeInTheDocument();
      });
    });

    it('displays fixed expenses as positive amount', async () => {
      renderCockpitPage();
      await waitFor(() => {
        expect(screen.getByText('Vaste lasten')).toBeInTheDocument();
        // Math.abs(-350800) = 350800 cents = € 3.508,00 (no minus sign)
        expect(screen.getByText(/3\.508,00/)).toBeInTheDocument();
      });
    });

    it('displays variable expenses as positive amount', async () => {
      renderCockpitPage();
      await waitFor(() => {
        expect(screen.getByText('Variabel')).toBeInTheDocument();
        // Math.abs(-31000) = 31000 cents = € 310,00 (no minus sign)
        expect(screen.getByText(/310,00/)).toBeInTheDocument();
      });
    });
  });

  describe('goals section', () => {
    it('displays the "Doelen" heading', async () => {
      renderCockpitPage();
      await waitFor(() => {
        expect(screen.getByText('Doelen')).toBeInTheDocument();
      });
    });

    it('renders buffer goal with progress bar and percentage', async () => {
      renderCockpitPage();
      await waitFor(() => {
        expect(screen.getByText('Lopende rekening')).toBeInTheDocument();
        // 28000 / 100000 = 28%
        expect(screen.getByText(/28%/)).toBeInTheDocument();
      });
    });

    it('renders debt goal with payoff projection', async () => {
      renderCockpitPage();
      await waitFor(() => {
        expect(screen.getByText('DUO schuld')).toBeInTheDocument();
        // 4336000 / 40400 = ~107 months from now
        // Should show some future date
        expect(screen.getByText(/schuldenvrij/i)).toBeInTheDocument();
      });
    });

    it('renders pension goal with monthly target', async () => {
      renderCockpitPage();
      await waitFor(() => {
        expect(screen.getByText('Pensioen')).toBeInTheDocument();
        expect(screen.getByText(/960/)).toBeInTheDocument();
      });
    });

    it('renders investment goal with current value', async () => {
      renderCockpitPage();
      await waitFor(() => {
        expect(screen.getByText('Crypto (Bitvavo)')).toBeInTheDocument();
        expect(screen.getByText(/1\.284,00/)).toBeInTheDocument();
      });
    });

    it('renders saving goal without target', async () => {
      renderCockpitPage();
      await waitFor(() => {
        expect(screen.getByText('Sparen Maya')).toBeInTheDocument();
        expect(screen.getByText(/100/)).toBeInTheDocument();
      });
    });
  });

  describe('month wrap-up card', () => {
    it('shows minimal CTA outside last 3 days of month', async () => {
      // Feb 10 → not last 3 days → shows minimal "Klaar met deze maand?"
      vi.useFakeTimers({ shouldAdvanceTime: true });
      vi.setSystemTime(new Date(2026, 1, 10, 14, 0));
      renderCockpitPage();
      await waitFor(() => {
        expect(screen.getByText(/klaar met deze maand/i)).toBeInTheDocument();
        const link = screen.getByRole('link', { name: /maandafsluiting/i });
        expect(link).toHaveAttribute('href', '/close');
      });
      vi.useRealTimers();
    });

    it('shows gradient CTA in last 3 days when all categorized', async () => {
      // Feb 27 of 28 → last 3 days, uncategorizedCount = 0
      vi.useFakeTimers({ shouldAdvanceTime: true });
      vi.setSystemTime(new Date(2026, 1, 27, 14, 0));
      vi.stubGlobal('fetch', mockFetch({
        cockpit: { ...COCKPIT_FEB, uncategorizedCount: 0 },
      }));
      renderCockpitPage();
      await waitFor(() => {
        expect(screen.getByText(/alles is gecategoriseerd/i)).toBeInTheDocument();
        const link = screen.getByRole('link', { name: /maand afsluiten/i });
        expect(link).toHaveAttribute('href', '/close');
      });
      vi.useRealTimers();
    });

    it('shows softer prompt in last 3 days when uncategorized remain', async () => {
      // Feb 27 of 28 → last 3 days, uncategorizedCount = 3
      vi.useFakeTimers({ shouldAdvanceTime: true });
      vi.setSystemTime(new Date(2026, 1, 27, 14, 0));
      renderCockpitPage();
      await waitFor(() => {
        expect(screen.getByText(/nog 3 transacties categoriseren/i)).toBeInTheDocument();
      });
      vi.useRealTimers();
    });
  });

  describe('uncategorized warning', () => {
    it('shows uncategorized warning outside last 3 days', async () => {
      // Feb 10 → not last 3 days → shows inline warning
      vi.useFakeTimers({ shouldAdvanceTime: true });
      vi.setSystemTime(new Date(2026, 1, 10, 14, 0));
      renderCockpitPage();
      await waitFor(() => {
        expect(screen.getByText(/3 ongecategoriseerd/i)).toBeInTheDocument();
      });
      vi.useRealTimers();
    });

    it('hides uncategorized warning in last 3 days (sidebar covers it)', async () => {
      // Feb 27 → last 3 days → sidebar MonthWrapUpCard shows the prompt instead
      vi.useFakeTimers({ shouldAdvanceTime: true });
      vi.setSystemTime(new Date(2026, 1, 27, 14, 0));
      renderCockpitPage();
      await waitFor(() => {
        expect(screen.getByText(/nog te besteden/i)).toBeInTheDocument();
      });
      expect(screen.queryByText(/ongecategoriseerd/i)).not.toBeInTheDocument();
      vi.useRealTimers();
    });

    it('hides uncategorized warning when count is 0', async () => {
      vi.stubGlobal('fetch', mockFetch({
        cockpit: { ...COCKPIT_FEB, uncategorizedCount: 0 },
      }));
      renderCockpitPage();
      await waitFor(() => {
        expect(screen.getByText(/nog te besteden/i)).toBeInTheDocument();
      });
      expect(screen.queryByText(/ongecategoriseerd/i)).not.toBeInTheDocument();
    });
  });
});
