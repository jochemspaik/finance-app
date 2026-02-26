import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import GoalsPage from '@/pages/GoalsPage';

// Mock sonner toast
vi.mock('sonner', () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
  },
}));

const mockGoals = [
  {
    id: 1,
    name: 'Lopende rekening',
    type: 'buffer',
    targetCents: 100000,
    currentCents: 28000,
    monthlyTargetCents: null,
    monthlyPaymentCents: null,
    interestRate: null,
    priority: 0,
    icon: null,
    createdAt: '2026-01-01',
  },
  {
    id: 2,
    name: 'DUO schuld',
    type: 'debt',
    targetCents: 0,
    currentCents: 4336000,
    monthlyTargetCents: null,
    monthlyPaymentCents: 40400,
    interestRate: 2.95,
    priority: 1,
    icon: null,
    createdAt: '2026-01-01',
  },
];

function renderGoalsPage() {
  return render(
    <MemoryRouter>
      <GoalsPage />
    </MemoryRouter>,
  );
}

function mockFetchGoals(goals = mockGoals) {
  return vi.fn().mockResolvedValue({
    ok: true,
    json: async () => goals,
  });
}

describe('GoalsPage', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', mockFetchGoals());
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('initial render', () => {
    it('renders the page heading', async () => {
      renderGoalsPage();
      expect(screen.getByText('Doelen')).toBeInTheDocument();
    });

    it('fetches and displays goals', async () => {
      renderGoalsPage();

      await waitFor(() => {
        expect(screen.getByText('Lopende rekening')).toBeInTheDocument();
        expect(screen.getByText('DUO schuld')).toBeInTheDocument();
      });
    });

    it('shows goal type labels', async () => {
      renderGoalsPage();

      await waitFor(() => {
        expect(screen.getByText('Buffer')).toBeInTheDocument();
        expect(screen.getByText('Schuld')).toBeInTheDocument();
      });
    });

    it('shows the "+ Nieuw doel" button', () => {
      renderGoalsPage();
      expect(screen.getByText('+ Nieuw doel')).toBeInTheDocument();
    });

    it('shows empty state when no goals', async () => {
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
        ok: true,
        json: async () => [],
      }));
      renderGoalsPage();

      await waitFor(() => {
        expect(screen.getByText(/stel financiële doelen in/i)).toBeInTheDocument();
      });
    });
  });

  describe('create goal', () => {
    it('shows create form when clicking "+ Nieuw doel"', async () => {
      renderGoalsPage();

      await waitFor(() => {
        expect(screen.getByText('Lopende rekening')).toBeInTheDocument();
      });

      fireEvent.click(screen.getByText('+ Nieuw doel'));

      expect(screen.getByLabelText('Naam')).toBeInTheDocument();
      expect(screen.getByLabelText('Type')).toBeInTheDocument();
      expect(screen.getByLabelText('Stand')).toBeInTheDocument();
    });

    it('shows type-specific fields for buffer', async () => {
      renderGoalsPage();
      await waitFor(() => {
        expect(screen.getByText('Lopende rekening')).toBeInTheDocument();
      });

      fireEvent.click(screen.getByText('+ Nieuw doel'));

      // Default type is buffer, should show Doel field
      expect(screen.getByLabelText('Doel')).toBeInTheDocument();
      // Should not show debt-specific fields
      expect(screen.queryByLabelText('Aflossing')).not.toBeInTheDocument();
      expect(screen.queryByLabelText('Rente')).not.toBeInTheDocument();
    });

    it('shows debt-specific fields when type is debt', async () => {
      renderGoalsPage();
      await waitFor(() => {
        expect(screen.getByText('Lopende rekening')).toBeInTheDocument();
      });

      fireEvent.click(screen.getByText('+ Nieuw doel'));
      fireEvent.change(screen.getByLabelText('Type'), { target: { value: 'debt' } });

      expect(screen.getByLabelText('Aflossing')).toBeInTheDocument();
      expect(screen.getByLabelText('Rente')).toBeInTheDocument();
      expect(screen.getByLabelText('Doel')).toBeInTheDocument();
    });

    it('shows saving-specific fields when type is saving', async () => {
      renderGoalsPage();
      await waitFor(() => {
        expect(screen.getByText('Lopende rekening')).toBeInTheDocument();
      });

      fireEvent.click(screen.getByText('+ Nieuw doel'));
      fireEvent.change(screen.getByLabelText('Type'), { target: { value: 'saving' } });

      expect(screen.getByLabelText('Doel')).toBeInTheDocument();
      expect(screen.getByLabelText('Per maand')).toBeInTheDocument();
    });

    it('submits create form and refetches', async () => {
      const createdGoal = {
        id: 3, name: 'Test', type: 'buffer', targetCents: 50000,
        currentCents: 0, monthlyTargetCents: null, monthlyPaymentCents: null,
        interestRate: null, priority: 0, icon: null, createdAt: '2026-02-26',
      };

      const fetchMock = vi.fn()
        // Initial fetch
        .mockResolvedValueOnce({ ok: true, json: async () => mockGoals })
        // POST create
        .mockResolvedValueOnce({ ok: true, json: async () => createdGoal })
        // Refetch after create
        .mockResolvedValueOnce({ ok: true, json: async () => [...mockGoals, createdGoal] });
      vi.stubGlobal('fetch', fetchMock);

      renderGoalsPage();
      await waitFor(() => {
        expect(screen.getByText('Lopende rekening')).toBeInTheDocument();
      });

      fireEvent.click(screen.getByText('+ Nieuw doel'));
      fireEvent.change(screen.getByLabelText('Naam'), { target: { value: 'Test' } });
      fireEvent.change(screen.getByLabelText('Doel'), { target: { value: '500' } });
      fireEvent.click(screen.getByText('Opslaan'));

      await waitFor(() => {
        // POST was called with correct data
        expect(fetchMock).toHaveBeenCalledWith('/api/goals', expect.objectContaining({
          method: 'POST',
        }));
      });
    });

    it('can cancel create form', async () => {
      renderGoalsPage();
      await waitFor(() => {
        expect(screen.getByText('Lopende rekening')).toBeInTheDocument();
      });

      fireEvent.click(screen.getByText('+ Nieuw doel'));
      expect(screen.getByLabelText('Naam')).toBeInTheDocument();

      fireEvent.click(screen.getByText('Annuleren'));
      expect(screen.queryByLabelText('Naam')).not.toBeInTheDocument();
    });
  });

  describe('edit goal', () => {
    it('populates form with existing data when clicking Bewerk', async () => {
      renderGoalsPage();
      await waitFor(() => {
        expect(screen.getByText('Lopende rekening')).toBeInTheDocument();
      });

      const editButtons = screen.getAllByText('Bewerk');
      fireEvent.click(editButtons[0]);

      expect(screen.getByLabelText('Naam')).toHaveValue('Lopende rekening');
      expect(screen.getByLabelText('Stand')).toHaveValue(280);
    });

    it('submits update and refetches', async () => {
      const updatedGoal = { ...mockGoals[0], name: 'Nieuwe naam' };

      const fetchMock = vi.fn()
        .mockResolvedValueOnce({ ok: true, json: async () => mockGoals })
        .mockResolvedValueOnce({ ok: true, json: async () => updatedGoal })
        .mockResolvedValueOnce({ ok: true, json: async () => [updatedGoal, mockGoals[1]] });
      vi.stubGlobal('fetch', fetchMock);

      renderGoalsPage();
      await waitFor(() => {
        expect(screen.getByText('Lopende rekening')).toBeInTheDocument();
      });

      const editButtons = screen.getAllByText('Bewerk');
      fireEvent.click(editButtons[0]);
      fireEvent.change(screen.getByLabelText('Naam'), { target: { value: 'Nieuwe naam' } });
      fireEvent.click(screen.getByText('Opslaan'));

      await waitFor(() => {
        expect(fetchMock).toHaveBeenCalledWith('/api/goals/1', expect.objectContaining({
          method: 'PUT',
        }));
      });
    });
  });

  describe('delete goal', () => {
    it('shows confirmation when clicking Verwijder', async () => {
      renderGoalsPage();
      await waitFor(() => {
        expect(screen.getByText('Lopende rekening')).toBeInTheDocument();
      });

      const deleteButtons = screen.getAllByText('Verwijder');
      fireEvent.click(deleteButtons[0]);

      expect(screen.getByText('Weet je het zeker?')).toBeInTheDocument();
      expect(screen.getByText('Ja')).toBeInTheDocument();
      expect(screen.getByText('Nee')).toBeInTheDocument();
    });

    it('cancels delete when clicking Nee', async () => {
      renderGoalsPage();
      await waitFor(() => {
        expect(screen.getByText('Lopende rekening')).toBeInTheDocument();
      });

      const deleteButtons = screen.getAllByText('Verwijder');
      fireEvent.click(deleteButtons[0]);
      fireEvent.click(screen.getByText('Nee'));

      expect(screen.queryByText('Weet je het zeker?')).not.toBeInTheDocument();
    });

    it('deletes goal when confirming with Ja', async () => {
      const fetchMock = vi.fn()
        .mockResolvedValueOnce({ ok: true, json: async () => mockGoals })
        .mockResolvedValueOnce({ ok: true, json: async () => ({ deleted: true }) })
        .mockResolvedValueOnce({ ok: true, json: async () => [mockGoals[1]] });
      vi.stubGlobal('fetch', fetchMock);

      renderGoalsPage();
      await waitFor(() => {
        expect(screen.getByText('Lopende rekening')).toBeInTheDocument();
      });

      const deleteButtons = screen.getAllByText('Verwijder');
      fireEvent.click(deleteButtons[0]);
      fireEvent.click(screen.getByText('Ja'));

      await waitFor(() => {
        expect(fetchMock).toHaveBeenCalledWith('/api/goals/1', expect.objectContaining({
          method: 'DELETE',
        }));
      });
    });
  });

  describe('error handling', () => {
    it('shows error message when fetch fails', async () => {
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
        ok: false,
        status: 500,
      }));

      renderGoalsPage();
      await waitFor(() => {
        expect(screen.getByText(/kan geen verbinding maken/i)).toBeInTheDocument();
      });
    });
  });
});
