import { fromDateKey, toDateKey } from './date';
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
  today: string;
  time_zone: string;
  first_date: string | null;
  totals: Breakdown[];
  categories: (Categorized & Breakdown)[];
  transactions: (Categorized & { id: string; title: string | null })[];
}

// The server supplies today's date in the family's calendar. Treat YYYY-MM-DD
// as a civil date, never as a UTC instant interpreted in the device zone.
export function monthWindow(date: string, offset = 0) {
  const first = fromDateKey(date.slice(0, 7) + '-01');
  first.setMonth(first.getMonth() + offset);
  const last = new Date(first.getFullYear(), first.getMonth() + 1, 0, 12);
  return { start_date: toDateKey(first), end_date: toDateKey(last) };
}

function add(map: Map<string, number>, key: string, amount: number) {
  map.set(key, (map.get(key) ?? 0) + amount);
}

// Daily totals already include category-only and itemized spending. Never add
// the detail rows again or infer a category from the viewer's personal data.
export function summarizeFamily(report: FamilyReport, end_date = report.today) {
  const now = fromDateKey(end_date);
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
