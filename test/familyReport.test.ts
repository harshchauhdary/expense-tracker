import assert from 'node:assert/strict';
import { test } from 'node:test';
import { reportWindow, summarizeFamily } from '../src/domain/familyReport';

test('family report covers a week across months without double counting or guessing hidden categories', () => {
  const now = new Date(2026, 6, 1, 12);
  assert.deepEqual(reportWindow(now), { start_date: '2026-06-29', end_date: '2026-07-01' });
  const a = { date: '2026-07-01', count: 1, currency: 'CAD', amount_minor: 438, member_id: 'a' };
  const b = { ...a, member_id: 'b', amount_minor: 500 };
  const c = { ...a, member_id: 'c', amount_minor: 800 };
  const food = { category_id: 'food', name: 'Food' };
  const result = summarizeFamily({
    totals: [a, b, c, { ...a, date: '2026-06-30' }, { ...b, date: '2026-07-02' }, { ...c, currency: 'USD' }],
    categories: [{ ...b, ...food }, { ...c, ...food }],
    transactions: [{ ...c, ...food, id: '1', title: null }],
  }, now);
  assert.deepEqual(result.summary, { day: 1738, week: 2176, month: 1738 });
  assert.deepEqual([...result.members], [['a', 438], ['b', 500], ['c', 800]]);
  assert.deepEqual([...result.categories], [['Food', 1300]]);
  assert.equal(result.undisclosed, 438);
  assert.equal(result.transactions.length, 1);
});
