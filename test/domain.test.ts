import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { fromDateKey, nextOccurrence } from '../src/domain/date';
import { errorMessage } from '../src/domain/errors';
import type { Expense } from '../src/domain/models';
import { formatMoney, parseAmountToMinorUnits, spendingSummary } from '../src/domain/money';

function expense(expenseDate: string, amountMinor: number): Expense {
  return {
    id: `${expenseDate}-${amountMinor}`,
    amountMinor,
    currency: 'CAD',
    title: null,
    categoryId: 'category_food',
    sharedWithFamily: false,
    familyMembershipId: null,
    expenseDate,
    recurringScheduleId: null,
    createdAt: `${expenseDate}T12:00:00.000Z`,
    syncStatus: 'pending',
  };
}

describe('money helpers', () => {
  it('parses valid amounts into integer minor units', () => {
    assert.equal(parseAmountToMinorUnits('12'), 1200);
    assert.equal(parseAmountToMinorUnits('12.3'), 1230);
    assert.equal(parseAmountToMinorUnits('1,234.56'), 123456);
  });

  it('rejects invalid and non-positive amounts', () => {
    assert.equal(parseAmountToMinorUnits(''), null);
    assert.equal(parseAmountToMinorUnits('0'), null);
    assert.equal(parseAmountToMinorUnits('-4'), null);
    assert.equal(parseAmountToMinorUnits('1.234'), null);
    assert.equal(parseAmountToMinorUnits('twelve'), null);
    assert.equal(parseAmountToMinorUnits('1,2'), null);
    assert.equal(parseAmountToMinorUnits('21,474,836.47'), 2147483647);
    assert.equal(parseAmountToMinorUnits('21474836.48'), null);
  });

  it('formats minor units without floating-point arithmetic', () => {
    assert.equal(formatMoney(123456, 'CAD'), '$1,234.56');
  });
});

describe('dashboard totals', () => {
  it('keeps day, Monday-based week, and month totals distinct', () => {
    const expenses = [
      expense('2026-07-18', 100),
      expense('2026-07-13', 200),
      expense('2026-07-12', 400),
      expense('2026-07-01', 800),
      expense('2026-06-30', 1600),
    ];

    assert.deepEqual(spendingSummary(expenses, new Date(2026, 6, 18, 12)), {
      day: 100,
      week: 300,
      month: 1500,
    });
  });
});

describe('recurrence dates', () => {
  it('rejects invalid calendar days instead of rolling into a different month', () => {
    assert.throws(() => fromDateKey('2026-02-29'), /Invalid date/);
  });
  it('advances daily and weekly schedules', () => {
    assert.equal(nextOccurrence('2026-07-18', 'daily', 2, '2026-07-18'), '2026-07-20');
    assert.equal(nextOccurrence('2026-07-18', 'weekly', 1, '2026-07-18'), '2026-07-25');
  });

  it('keeps a month-end anchor instead of drifting after February', () => {
    assert.equal(nextOccurrence('2026-01-31', 'monthly', 1, '2026-01-31'), '2026-02-28');
    assert.equal(nextOccurrence('2026-02-28', 'monthly', 1, '2026-01-31'), '2026-03-31');
  });

  it('clamps yearly leap-day schedules', () => {
    assert.equal(nextOccurrence('2024-02-29', 'yearly', 1, '2024-02-29'), '2025-02-28');
    assert.equal(nextOccurrence('2027-02-28', 'yearly', 1, '2024-02-29'), '2028-02-29');
  });
});

describe('error messages', () => {
  it('preserves messages from Error instances and PostgREST-shaped objects', () => {
    assert.equal(errorMessage(new Error('network unavailable'), 'fallback'), 'network unavailable');
    assert.equal(errorMessage({ message: 'row-level policy denied the write' }, 'fallback'), 'row-level policy denied the write');
  });

  it('uses the fallback for unknown failure values', () => {
    assert.equal(errorMessage({ code: '42501' }, 'Cloud sync failed.'), 'Cloud sync failed.');
  });
});
