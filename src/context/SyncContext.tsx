import { useSQLiteContext } from 'expo-sqlite';
import { AppState, RefreshControl } from 'react-native';
import { addNetworkStateListener } from 'expo-network';
import { createContext, type PropsWithChildren, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { SupabaseTransport, SyncService } from '../cloud/syncService';
import { supabase } from '../cloud/supabase';
import { ExpenseRepository } from '../data/expenseRepository';
import { errorMessage } from '../domain/errors';
import { useAuth } from './AuthContext';
import { useExpenses } from './ExpenseContext';

export type SyncState = 'local' | 'idle' | 'syncing' | 'synced' | 'error';

interface SyncContextValue {
  state: SyncState;
  error: string | null;
  syncNow: () => Promise<boolean>;
}

const SyncContext = createContext<SyncContextValue | null>(null);

export function SyncProvider({ children }: PropsWithChildren) {
  const db = useSQLiteContext();
  const { user } = useAuth();
  const { localRevision, refresh } = useExpenses();
  const [state, setState] = useState<SyncState>(supabase ? 'idle' : 'local');
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef<Promise<boolean> | null>(null);
  const rerunRequested = useRef(false);
  const active = useRef(true);
  const retryDelay = useRef(5000);
  const service = useMemo(
    () => supabase && user ? new SyncService(new ExpenseRepository(db, user.id), new SupabaseTransport(supabase)) : null,
    [db, user],
  );

  const syncNow = useCallback(async () => {
    if (!service || !user) {
      setState(supabase ? 'idle' : 'local');
      return false;
    }
    if (inFlight.current) {
      rerunRequested.current = true;
      return inFlight.current;
    }

    const operation = (async () => {
      let synced = false;
      do {
        rerunRequested.current = false;
        setState('syncing');
        setError(null);
        try {
          await service.sync(user.id, () => active.current);
          if (!active.current) return false;
          await refresh();
          retryDelay.current = 5000;
          setState('synced');
          synced = true;
        } catch (caught) {
          if (!active.current) return false;
          await refresh();
          setError(errorMessage(caught, 'Cloud sync failed.'));
          setState('error');
          synced = false;
        }
      } while (active.current && rerunRequested.current);
      return synced;
    })();
    inFlight.current = operation;
    try {
      return await operation;
    } finally {
      if (inFlight.current === operation) inFlight.current = null;
    }
  }, [refresh, service, user]);

  useEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);

  useEffect(() => {
    if (user) void syncNow();
    else setState(supabase ? 'idle' : 'local');
    const subscription = AppState.addEventListener('change', next => {
      if (user && next === 'active') void syncNow();
    });
    return () => subscription.remove();
  }, [syncNow, user]);

  useEffect(() => {
    if (!user) return;
    let offline = false;
    const connection = addNetworkStateListener(network => {
      const wasOffline = offline;
      offline = network.isConnected === false || network.isInternetReachable === false;
      if (wasOffline && !offline && AppState.currentState === 'active') void syncNow();
    });
    // Refresh only an active, idle account. Even a user without groups can
    // acquire one on another device or after an owner approves a request.
    const timer = setInterval(() => {
      if (!offline && AppState.currentState === 'active' && !inFlight.current && retryDelay.current === 5000) {
        void syncNow();
      }
    }, 60000);
    return () => { clearInterval(timer); connection.remove(); };
  }, [syncNow, user]);

  useEffect(() => {
    if (!user || state !== 'error') return;
    const timeout = setTimeout(() => {
      retryDelay.current = Math.min(retryDelay.current * 2, 300000);
      void syncNow();
    }, retryDelay.current);
    return () => clearTimeout(timeout);
  }, [state, syncNow, user]);

  useEffect(() => {
    // Include deletes and edits that don't change the visible pending count.
    if (!user || localRevision === 0) return;
    const timeout = setTimeout(() => void syncNow(), 800);
    return () => clearTimeout(timeout);
  }, [localRevision, syncNow, user]);

  const value = useMemo<SyncContextValue>(() => ({ state, error, syncNow }), [state, error, syncNow]);
  return <SyncContext.Provider value={value}>{children}</SyncContext.Provider>;
}

export function useSync(): SyncContextValue {
  const value = useContext(SyncContext);
  if (!value) throw new Error('useSync must be used inside SyncProvider.');
  return value;
}

export function usePullToRefresh() {
  const { user } = useAuth();
  const { syncNow } = useSync();
  const [refreshing, setRefreshing] = useState(false);
  if (!user) return undefined;
  return <RefreshControl refreshing={refreshing} onRefresh={async () => {
    setRefreshing(true);
    try { await syncNow(); } finally { setRefreshing(false); }
  }} />;
}
