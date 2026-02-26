export interface Goal {
  id: number;
  name: string;
  type: string;
  targetCents: number | null;
  currentCents: number;
  monthlyTargetCents: number | null;
  monthlyPaymentCents: number | null;
  interestRate: number | null;
  priority: number;
  icon: string | null;
  createdAt: string;
}

export interface CockpitData {
  income: number;
  fixedExpenses: number;
  variableExpenses: number;
  budget: number;
  remaining: number;
  uncategorizedCount: number;
}

export interface Category {
  id: number;
  name: string;
  color: string | null;
  isFixed: number;
}

export interface MonthlyPlan {
  id: number;
  month: string;
  plannedVariableBudgetCents: number | null;
  notes: string | null;
  closedAt: string | null;
}
