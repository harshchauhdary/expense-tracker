export type SyncStatus = 'pending' | 'synced';

export type RecurrenceFrequency = 'daily' | 'weekly' | 'monthly' | 'yearly';

export interface Category {
  id: string;
  name: string;
  icon: string;
  color: string;
  isDefault: boolean;
  archived: boolean;
  syncStatus: SyncStatus;
}

export interface Expense {
  id: string;
  amountMinor: number;
  currency: string;
  title: string | null;
  categoryId: string;
  sharedWithFamily: boolean;
  familyMembershipId: string | null;
  expenseDate: string;
  recurringScheduleId: string | null;
  createdAt: string;
  syncStatus: SyncStatus;
}

export interface RecurringSchedule {
  id: string;
  amountMinor: number;
  currency: string;
  title: string | null;
  categoryId: string;
  sharedWithFamily: boolean;
  familyMembershipId: string | null;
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
  recurringSchedules: RecurringSchedule[];
}

export interface AddExpenseInput {
  amountMinor: number;
  currency: string;
  title?: string;
  categoryId: string;
  sharedWithFamily?: boolean;
  familyMembershipId?: string | null;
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
