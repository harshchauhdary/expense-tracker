export type SyncStatus = 'pending' | 'synced';

export type RecurrenceFrequency = 'daily' | 'weekly' | 'monthly' | 'yearly';

export interface Category {
  readOnly?: boolean;
  id: string;
  name: string;
  icon: string;
  color: string;
  isDefault: boolean;
  archived: boolean;
  syncStatus: SyncStatus;
}

export interface ExpenseGroup {
  readOnly?: boolean;
  role?: 'owner' | 'admin' | 'member';
  id: string;
  name: string;
  color: string;
  memberCount: number;
  syncStatus: SyncStatus;
}

export interface Expense {
  readOnly?: boolean;
  id: string;
  amountMinor: number;
  currency: string;
  title: string | null;
  categoryId: string;
  groupId: string | null;
  expenseDate: string;
  recurringScheduleId: string | null;
  createdAt: string;
  syncStatus: SyncStatus;
}

export interface RecurringSchedule {
  readOnly?: boolean;
  id: string;
  amountMinor: number;
  currency: string;
  title: string | null;
  categoryId: string;
  groupId: string | null;
  frequency: RecurrenceFrequency;
  intervalCount: number;
  startDate: string;
  nextOccurrence: string;
  endDate: string | null;
  paused: boolean;
  syncStatus: SyncStatus;
}

export interface ExpenseSnapshot {
  categories: Category[];
  expenses: Expense[];
  groups: ExpenseGroup[];
  recurringSchedules: RecurringSchedule[];
}

export interface AddExpenseInput {
  amountMinor: number;
  currency: string;
  title?: string;
  categoryId: string;
  groupId?: string | null;
  expenseDate: string;
}

export interface AddRecurringScheduleInput extends AddExpenseInput {
  frequency: RecurrenceFrequency;
  intervalCount?: number;
  endDate?: string | null;
}

export interface AddCategoryInput {
  name: string;
  icon: string;
  color: string;
}

export interface AddGroupInput {
  name: string;
  color: string;
}
