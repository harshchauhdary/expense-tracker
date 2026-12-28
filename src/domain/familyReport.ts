import { startOfWeek, toDateKey } from './date';
import { spendingSummary } from './money';

interface Amount {
  member_id: string;
  date: string;
  currency: string;
  amount_minor: number;
}
interface Breakdown extends Amount { count: number }
interface Categorized extends Amount { category_id: string; name: string }
export interface FamilyReport {
  totals: Breakdown[];
  categories: (Categorized & Breakdown)[];
  transactions: (Categorized & { id: string; title: string | null })[];
}

export function reportWindow(now: Date) {
  const end_date = toDateKey(now);
  const month = end_date.slice(0, 7) + '-01';
  const week = toDateKey(startOfWeek(now));
  return { start_date: week < month ? week : month, end_date };
}

function add(map: Map<string, number>, key: string, amount: number) {
  map.set(key, (map.get(key) ?? 0) + amount);
}

// Daily totals already include category-only and itemized spending. Never add
// the detail rows again or infer a category from the viewer's personal data.
export function summarizeFamily(report: FamilyReport, now: Date) {
  const { end_date } = reportWindow(now);
  const inMonth = (row: Amount) => row.currency === 'CAD' && row.date <= end_date
    && row.date.startsWith(end_date.slice(0, 8));
  const totals = report.totals.filter(row => row.currency === 'CAD');
  const summary = spendingSummary(totals.map(row => ({
    expenseDate: row.date, amountMinor: row.amount_minor,
  })), now);
  const members = new Map<string, number>();
  const categories = new Map<string, number>();
  let undisclosed = summary.month;
  for (const row of totals.filter(inMonth)) add(members, row.member_id, row.amount_minor);
  for (const row of report.categories.filter(inMonth)) {
    add(categories, row.name, row.amount_minor);
    undisclosed -= row.amount_minor;
  }
  const transactions = report.transactions.filter(inMonth).sort((a, b) => b.date.localeCompare(a.date));
  return { summary, members, categories, undisclosed, transactions };
}
