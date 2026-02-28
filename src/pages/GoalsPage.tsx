import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { toast } from 'sonner';
import { formatEuro } from '@/lib/format';
import type { Goal } from '@/lib/types';

interface GoalForm {
  name: string;
  type: string;
  currentCents: string;
  targetCents: string;
  monthlyTargetCents: string;
  monthlyPaymentCents: string;
  interestRate: string;
  icon: string;
}

const GOAL_TYPES = [
  { value: 'buffer', label: 'Buffer' },
  { value: 'debt', label: 'Schuld' },
  { value: 'saving', label: 'Sparen' },
  { value: 'pension', label: 'Pensioen' },
  { value: 'investment', label: 'Belegging' },
] as const;

const TYPE_LABELS: Record<string, string> = Object.fromEntries(
  GOAL_TYPES.map(t => [t.value, t.label]),
);

function fieldsForType(type: string) {
  switch (type) {
    case 'buffer': return { target: true, monthly: false, payment: false, interest: false };
    case 'debt': return { target: true, monthly: false, payment: true, interest: true };
    case 'saving': return { target: true, monthly: true, payment: false, interest: false };
    case 'pension': return { target: false, monthly: true, payment: false, interest: false };
    case 'investment': return { target: false, monthly: false, payment: false, interest: false };
    default: return { target: false, monthly: false, payment: false, interest: false };
  }
}

function emptyForm(): GoalForm {
  return {
    name: '',
    type: 'buffer',
    currentCents: '',
    targetCents: '',
    monthlyTargetCents: '',
    monthlyPaymentCents: '',
    interestRate: '',
    icon: '',
  };
}

function goalToForm(goal: Goal): GoalForm {
  return {
    name: goal.name,
    type: goal.type,
    currentCents: (goal.currentCents / 100).toString(),
    targetCents: goal.targetCents != null ? (goal.targetCents / 100).toString() : '',
    monthlyTargetCents: goal.monthlyTargetCents != null ? (goal.monthlyTargetCents / 100).toString() : '',
    monthlyPaymentCents: goal.monthlyPaymentCents != null ? (goal.monthlyPaymentCents / 100).toString() : '',
    interestRate: goal.interestRate != null ? goal.interestRate.toString() : '',
    icon: goal.icon ?? '',
  };
}

function formToPayload(form: GoalForm) {
  const fields = fieldsForType(form.type);
  const payload: Record<string, unknown> = {
    name: form.name,
    type: form.type,
    currentCents: Math.round(parseFloat(form.currentCents || '0') * 100),
    icon: form.icon || null,
  };
  if (fields.target) {
    payload.targetCents = Math.round(parseFloat(form.targetCents || '0') * 100);
  }
  if (fields.monthly) {
    payload.monthlyTargetCents = Math.round(parseFloat(form.monthlyTargetCents || '0') * 100);
  }
  if (fields.payment) {
    payload.monthlyPaymentCents = Math.round(parseFloat(form.monthlyPaymentCents || '0') * 100);
  }
  if (fields.interest) {
    payload.interestRate = parseFloat(form.interestRate || '0');
  }
  return payload;
}

const inputClass = 'text-[13px] border border-border/50 rounded-lg px-2.5 py-1.5 bg-card text-foreground w-full focus:outline-none focus:ring-1 focus:ring-ring';

export default function GoalsPage() {
  useEffect(() => { document.title = 'Lumina — Doelen'; }, []);

  const [goals, setGoals] = useState<Goal[]>([]);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [form, setForm] = useState<GoalForm>(emptyForm());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [deleteConfirm, setDeleteConfirm] = useState<number | null>(null);

  async function fetchGoals() {
    try {
      const res = await fetch('/api/goals');
      if (!res.ok) throw new Error(`${res.status}`);
      const data = await res.json();
      setGoals(data);
      setError(null);
    } catch {
      setError('Kan geen verbinding maken met de server');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    fetchGoals();
  }, []);

  function startCreate() {
    setEditingId(null);
    setForm(emptyForm());
    setShowCreate(true);
  }

  function startEdit(goal: Goal) {
    setShowCreate(false);
    setEditingId(goal.id);
    setForm(goalToForm(goal));
  }

  function cancelForm() {
    setShowCreate(false);
    setEditingId(null);
  }

  async function handleSave() {
    const payload = formToPayload(form);

    try {
      if (editingId != null) {
        const res = await fetch(`/api/goals/${editingId}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        if (!res.ok) throw new Error(`${res.status}`);
        toast.success('Doel bijgewerkt');
      } else {
        const res = await fetch('/api/goals', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        if (!res.ok) throw new Error(`${res.status}`);
        toast.success('Doel aangemaakt');
      }
      cancelForm();
      fetchGoals();
    } catch {
      toast.error('Opslaan mislukt');
    }
  }

  async function handleDelete(id: number) {
    try {
      const res = await fetch(`/api/goals/${id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error(`${res.status}`);
      setDeleteConfirm(null);
      toast.success('Doel verwijderd');
      fetchGoals();
    } catch {
      toast.error('Verwijderen mislukt');
    }
  }

  const fields = fieldsForType(form.type);

  const isEditing = showCreate || editingId != null;

  return (
    <div className="p-6 pt-8">
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-lg font-semibold tracking-tight">Doelen</h1>
        {!isEditing && (
          <Button
            variant="outline"
            size="sm"
            className="rounded-lg text-[13px] h-7"
            onClick={startCreate}
          >
            + Nieuw doel
          </Button>
        )}
      </div>

      {error ? (
        <p className="text-[13px] text-red-400">{error}</p>
      ) : loading ? (
        <p className="text-[13px] text-muted-foreground">Laden...</p>
      ) : (
        <>
          {isEditing && (
            <div className="border border-border/50 rounded-lg p-4 mb-6 bg-card">
              <div className="grid gap-3">
                <div>
                  <label htmlFor="goal-name" className="text-[11px] text-muted-foreground block mb-1">Naam</label>
                  <input
                    id="goal-name"
                    type="text"
                    className={inputClass}
                    value={form.name}
                    onChange={e => setForm({ ...form, name: e.target.value })}
                  />
                </div>
                <div>
                  <label htmlFor="goal-type" className="text-[11px] text-muted-foreground block mb-1">Type</label>
                  <select
                    id="goal-type"
                    className={inputClass}
                    value={form.type}
                    onChange={e => setForm({ ...form, type: e.target.value })}
                  >
                    {GOAL_TYPES.map(t => (
                      <option key={t.value} value={t.value}>{t.label}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="goal-current" className="text-[11px] text-muted-foreground block mb-1">Stand</label>
                  <input
                    id="goal-current"
                    type="number"
                    step="0.01"
                    className={inputClass}
                    value={form.currentCents}
                    onChange={e => setForm({ ...form, currentCents: e.target.value })}
                  />
                </div>
                {fields.target && (
                  <div>
                    <label htmlFor="goal-target" className="text-[11px] text-muted-foreground block mb-1">Doel</label>
                    <input
                      id="goal-target"
                      type="number"
                      step="0.01"
                      className={inputClass}
                      value={form.targetCents}
                      onChange={e => setForm({ ...form, targetCents: e.target.value })}
                    />
                  </div>
                )}
                {fields.monthly && (
                  <div>
                    <label htmlFor="goal-monthly" className="text-[11px] text-muted-foreground block mb-1">Per maand</label>
                    <input
                      id="goal-monthly"
                      type="number"
                      step="0.01"
                      className={inputClass}
                      value={form.monthlyTargetCents}
                      onChange={e => setForm({ ...form, monthlyTargetCents: e.target.value })}
                    />
                  </div>
                )}
                {fields.payment && (
                  <div>
                    <label htmlFor="goal-payment" className="text-[11px] text-muted-foreground block mb-1">Aflossing</label>
                    <input
                      id="goal-payment"
                      type="number"
                      step="0.01"
                      className={inputClass}
                      value={form.monthlyPaymentCents}
                      onChange={e => setForm({ ...form, monthlyPaymentCents: e.target.value })}
                    />
                  </div>
                )}
                {fields.interest && (
                  <div>
                    <label htmlFor="goal-interest" className="text-[11px] text-muted-foreground block mb-1">Rente</label>
                    <input
                      id="goal-interest"
                      type="number"
                      step="0.01"
                      className={inputClass}
                      value={form.interestRate}
                      onChange={e => setForm({ ...form, interestRate: e.target.value })}
                    />
                  </div>
                )}
                <div>
                  <label htmlFor="goal-icon" className="text-[11px] text-muted-foreground block mb-1">Icon</label>
                  <input
                    id="goal-icon"
                    type="text"
                    className={inputClass}
                    value={form.icon}
                    onChange={e => setForm({ ...form, icon: e.target.value })}
                  />
                </div>
                <div className="flex items-center gap-2 pt-1">
                  <Button size="sm" className="rounded-lg text-[13px] h-7" onClick={handleSave}>
                    Opslaan
                  </Button>
                  <Button variant="ghost" size="sm" className="rounded-lg text-[13px] h-7" onClick={cancelForm}>
                    Annuleren
                  </Button>
                </div>
              </div>
            </div>
          )}

          {goals.length === 0 && !isEditing ? (
            <Card className="p-6 border-dashed border-border/50">
              <p className="text-[13px] font-medium mb-1">Stel financiële doelen in</p>
              <p className="text-[13px] text-muted-foreground mb-4">
                Houd je spaardoelen, schulden en investeringen bij.
              </p>
              <Button
                size="sm"
                className="rounded-lg text-[13px] h-7"
                onClick={startCreate}
              >
                + Nieuw doel
              </Button>
            </Card>
          ) : (
            <div className="space-y-3">
              {Object.entries(
                goals.reduce<Record<string, Goal[]>>((acc, goal) => {
                  const type = goal.type;
                  if (!acc[type]) acc[type] = [];
                  acc[type].push(goal);
                  return acc;
                }, {}),
              ).map(([type, typeGoals]) => (
                <div key={type}>
                  <p className="text-[11px] uppercase tracking-wider text-muted-foreground mb-1">
                    {TYPE_LABELS[type] ?? type}
                  </p>
                  <div className="border border-border/30 rounded-lg overflow-hidden">
                    {typeGoals.map((goal, i) => (
                      <div
                        key={goal.id}
                        className={`group flex items-center gap-3 px-3 py-2.5 hover:bg-accent/30 transition-colors ${
                          i < typeGoals.length - 1 ? 'border-b border-border/20' : ''
                        }`}
                      >
                        {goal.icon && (
                          <span className="text-base shrink-0">{goal.icon}</span>
                        )}
                        <div className="min-w-0 flex-1">
                          <p className="text-[13px] truncate">{goal.name}</p>
                          {goal.targetCents != null && goal.targetCents > 0 && (
                            <div className="flex items-center gap-2 mt-1">
                              <div className="flex-1 h-1.5 rounded-full bg-muted overflow-hidden">
                                <div
                                  className="h-full rounded-full bg-emerald-400 transition-all"
                                  style={{ width: `${Math.min(100, Math.round((goal.currentCents / goal.targetCents) * 100))}%` }}
                                />
                              </div>
                              <p className="text-[11px] tabular-nums text-muted-foreground">
                                {Math.round((goal.currentCents / goal.targetCents) * 100)}%
                              </p>
                            </div>
                          )}
                        </div>
                        <div className="shrink-0 text-right">
                          <p className="text-[13px] font-medium tabular-nums">
                            {formatEuro(goal.currentCents)}
                            {goal.targetCents != null && goal.targetCents > 0 && (
                              <span className="text-muted-foreground"> / {formatEuro(goal.targetCents)}</span>
                            )}
                          </p>
                        </div>
                        <div className="shrink-0 flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                          {deleteConfirm === goal.id ? (
                            <>
                              <span className="text-[11px] text-muted-foreground mr-1">Weet je het zeker?</span>
                              <Button
                                variant="ghost"
                                size="xs"
                                className="text-[11px] text-red-400"
                                onClick={() => handleDelete(goal.id)}
                              >
                                Ja
                              </Button>
                              <Button
                                variant="ghost"
                                size="xs"
                                className="text-[11px]"
                                onClick={() => setDeleteConfirm(null)}
                              >
                                Nee
                              </Button>
                            </>
                          ) : (
                            <>
                              <Button
                                variant="ghost"
                                size="xs"
                                className="text-[11px]"
                                onClick={() => startEdit(goal)}
                              >
                                Bewerk
                              </Button>
                              <Button
                                variant="ghost"
                                size="xs"
                                className="text-[11px] text-red-400"
                                onClick={() => setDeleteConfirm(goal.id)}
                              >
                                Verwijder
                              </Button>
                            </>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
