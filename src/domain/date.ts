import type { RecurrenceFrequency } from './models';

const DATE_KEY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export function toDateKey(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function fromDateKey(value: string): Date {
  if (!DATE_KEY_PATTERN.test(value)) {
    throw new Error(`Invalid date key: ${value}`);
  }

  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(year, month - 1, day, 12);
  if (toDateKey(date) !== value) throw new Error(`Invalid date key: ${value}`);
  return date;
}

function daysInMonth(year: number, monthIndex: number): number {
  return new Date(year, monthIndex + 1, 0).getDate();
}

export function nextOccurrence(
  currentDate: string,
  frequency: RecurrenceFrequency,
  intervalCount: number,
  anchorDate: string,
): string {
  const interval = Math.max(1, Math.floor(intervalCount));
  const current = fromDateKey(currentDate);
  const anchor = fromDateKey(anchorDate);

  if (frequency === 'daily') {
    current.setDate(current.getDate() + interval);
    return toDateKey(current);
  }

  if (frequency === 'weekly') {
    current.setDate(current.getDate() + interval * 7);
    return toDateKey(current);
  }

  if (frequency === 'monthly') {
    const targetMonth = current.getMonth() + interval;
    const targetYear = current.getFullYear() + Math.floor(targetMonth / 12);
    const normalizedMonth = ((targetMonth % 12) + 12) % 12;
    const day = Math.min(anchor.getDate(), daysInMonth(targetYear, normalizedMonth));
    return toDateKey(new Date(targetYear, normalizedMonth, day, 12));
  }

  const targetYear = current.getFullYear() + interval;
  const day = Math.min(anchor.getDate(), daysInMonth(targetYear, anchor.getMonth()));
  return toDateKey(new Date(targetYear, anchor.getMonth(), day, 12));
}

export function startOfWeek(date: Date): Date {
  const result = new Date(date);
  const day = result.getDay();
  const distanceFromMonday = day === 0 ? 6 : day - 1;
  result.setDate(result.getDate() - distanceFromMonday);
  result.setHours(0, 0, 0, 0);
  return result;
}
