import type { Expense } from './models';
import { startOfWeek, toDateKey } from './date';

export interface SpendingSummary {
  month: number;
  week: number;
  day: number;
}

export function parseAmountToMinorUnits(value: string): number | null {
  const normalized = value.trim();
  if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{0,2})?$/.test(normalized)) {
    return null;
  }

  const [whole, fraction = ''] = normalized.replace(/,/g, '').split('.');
  const minor = Number(whole + fraction.padEnd(2, '0'));
  // The cloud schema uses a positive PostgreSQL integer.
  return minor > 0 && minor <= 2_147_483_647 ? minor : null;
}

export function formatMoney(amountMinor: number, currency = 'CAD'): string {
  // Older shared records may predate the cloud currency constraint.
  if (!/^[A-Za-z]{3}$/.test(currency)) return '—';
  return new Intl.NumberFormat('en-CA', {
    style: 'currency',
    currency,
    minimumFractionDigits: 2,
  }).format(amountMinor / 100);
}

export function spendingSummary(expenses: Expense[], now = new Date()): SpendingSummary {
  const today = toDateKey(now);
  const weekStart = toDateKey(startOfWeek(now));
  const monthStart = `${today.slice(0, 7)}-01`;

  return expenses.reduce<SpendingSummary>(
    (summary, expense) => {
      if (expense.expenseDate >= monthStart && expense.expenseDate <= today) {
        summary.month += expense.amountMinor;
      }
      if (expense.expenseDate >= weekStart && expense.expenseDate <= today) {
        summary.week += expense.amountMinor;
      }
      if (expense.expenseDate === today) {
        summary.day += expense.amountMinor;
      }
      return summary;
    },
    { month: 0, week: 0, day: 0 },
  );
}

export function categoryTotals(expenses: Expense[]): Map<string, number> {
  return expenses.reduce((totals, expense) => {
    totals.set(expense.categoryId, (totals.get(expense.categoryId) ?? 0) + expense.amountMinor);
    return totals;
  }, new Map<string, number>());
}

export function isExpenseInCurrentMonth(expense: Expense, now = new Date()): boolean {
  const today = toDateKey(now);
  return expense.expenseDate.startsWith(today.slice(0, 8)) && expense.expenseDate <= today;
}
