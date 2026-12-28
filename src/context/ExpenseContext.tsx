import { useSQLiteContext } from 'expo-sqlite';
import {
  createContext,
  type PropsWithChildren,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { AppState } from 'react-native';
import { ExpenseRepository } from '../data/expenseRepository';
import { useAuth } from './AuthContext';
import type {
  AddCategoryInput,
  AddExpenseInput,
  AddRecurringScheduleInput,
  ExpenseSnapshot,
} from '../domain/models';

interface ExpenseContextValue extends ExpenseSnapshot {
  loading: boolean;
  error: string | null;
  localRevision: number;
  hasGuestData: boolean;
  importGuestData: () => Promise<void>;
  refresh: () => Promise<void>;
  addExpense: (input: AddExpenseInput) => Promise<void>;
  addRecurringSchedule: (input: AddRecurringScheduleInput) => Promise<void>;
  addCategory: (input: AddCategoryInput) => Promise<void>;
  updateCategory: (id: string, input: AddCategoryInput) => Promise<void>;
  archiveCategory: (id: string, replacementId?: string) => Promise<void>;
  setExpenseShared: (id: string, shared: boolean, membershipId?: string | null) => Promise<void>;
  setScheduleShared: (id: string, shared: boolean, membershipId?: string | null) => Promise<void>;
  deleteExpense: (id: string) => Promise<void>;
  setSchedulePaused: (id: string, paused: boolean) => Promise<void>;
}

const EMPTY_SNAPSHOT: ExpenseSnapshot = {
  categories: [],
  expenses: [],
  recurringSchedules: [],
};

const ExpenseContext = createContext<ExpenseContextValue | null>(null);

export function ExpenseProvider({ children }: PropsWithChildren) {
  const { user, loading } = useAuth();
  if (loading) return null;
  // Reset all ledger state (including drafts and in-flight sync) on account
  // changes, not on routine access token refreshes.
  return <AccountExpenses key={user?.id ?? 'guest'} owner={user?.id ?? null}>{children}</AccountExpenses>;
}

function AccountExpenses({ children, owner }: PropsWithChildren<{ owner: string | null }>) {
  const db = useSQLiteContext();
  const repository = useMemo(() => new ExpenseRepository(db, owner), [db, owner]);
  const [snapshot, setSnapshot] = useState<ExpenseSnapshot>(EMPTY_SNAPSHOT);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [hasGuestData, setHasGuestData] = useState(false);
  const [localRevision, setLocalRevision] = useState(0);
  const latestRefresh = useRef(0);

  const refresh = useCallback(async () => {
    const revision = ++latestRefresh.current;
    try {
      if (await repository.materializeDueRecurring()) setLocalRevision(n => n + 1);
      const next = await repository.getSnapshot();
      const guests = !!owner && await repository.hasGuestData();
      if (revision !== latestRefresh.current) return;
      setSnapshot(next);
      setHasGuestData(guests);
      setError(null);
    } catch (caught) {
      if (revision !== latestRefresh.current) return;
      setError(caught instanceof Error ? caught.message : 'Could not load your expenses.');
    } finally {
      if (revision === latestRefresh.current) setLoading(false);
    }
  }, [repository, owner]);

  useEffect(() => {
    void refresh();
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') void refresh();
    });
    let timer: ReturnType<typeof setTimeout>;
    const scheduleMidnight = () => {
      const tomorrow = new Date();
      tomorrow.setHours(24, 0, 0, 0);
      timer = setTimeout(() => {
        void refresh();
        scheduleMidnight();
      }, tomorrow.getTime() - Date.now());
    };
    scheduleMidnight();
    return () => {
      clearTimeout(timer);
      subscription.remove();
    };
  }, [refresh]);

  const mutate = useCallback(
    async (operation: () => Promise<void>) => {
      await operation();
      setLocalRevision(n => n + 1);
      await refresh();
    },
    [refresh],
  );

  const value = useMemo<ExpenseContextValue>(
    () => ({
      ...snapshot,
      loading,
      error,
      localRevision,
      hasGuestData,
      importGuestData: () => mutate(async () => {
        if (!owner) throw new Error('Sign in to import guest data.');
        await repository.claimLocalData(owner);
      }),
      refresh,
      addExpense: (input) => mutate(() => repository.addExpense(input)),
      addRecurringSchedule: (input) => mutate(() => repository.addRecurringSchedule(input)),
      addCategory: (input) => mutate(() => repository.addCategory(input)),
      updateCategory: (id, input) => mutate(() => repository.updateCategory(id, input)),
      archiveCategory: (id, replacementId) => mutate(() => repository.archiveCategory(id, replacementId)),
      setExpenseShared: (id, shared, membershipId) => mutate(() => repository.setExpenseShared(id, shared, membershipId)),
      setScheduleShared: (id, shared, membershipId) => mutate(() => repository.setScheduleShared(id, shared, membershipId)),
      deleteExpense: (id) => mutate(() => repository.deleteExpense(id)),
      setSchedulePaused: (id, paused) => mutate(() => repository.setSchedulePaused(id, paused)),
    }),
    [snapshot, loading, error, refresh, mutate, repository, localRevision, hasGuestData, owner],
  );

  return <ExpenseContext.Provider value={value}>{children}</ExpenseContext.Provider>;
}

export function useExpenses(): ExpenseContextValue {
  const value = useContext(ExpenseContext);
  if (!value) {
    throw new Error('useExpenses must be used inside ExpenseProvider.');
  }
  return value;
}
