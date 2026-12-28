import { addNetworkStateListener } from 'expo-network';
import { createContext, type PropsWithChildren, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { getFamilyState, type FamilyMember, type FamilyState } from '../cloud/family';
import { supabase } from '../cloud/supabase';
import { monthWindow, type FamilyReport } from '../domain/familyReport';
import { useAuth } from './AuthContext';
import { useSync } from './SyncContext';

interface FamilyContextValue {
  family: FamilyState | null;
  self: FamilyMember | undefined;
  loading: boolean;
  error: string | null;
  refreshFamily: () => Promise<void>;
  clearFamily: () => void;
  combined: boolean;
  showFamily: (combined: boolean) => void;
  report: FamilyReport | null;
  historyMonth: string | null;
  browseMonth: (month: string | null) => void;
}
const FamilyContext = createContext<FamilyContextValue | null>(null);

export function FamilyProvider({ children }: PropsWithChildren) {
  const { user } = useAuth();
  const { state } = useSync();
  const [family, setFamily] = useState<FamilyState | null>(null);
  const [report, setReport] = useState<FamilyReport | null>(null);
  const [historyMonth, setHistoryMonth] = useState<string | null>(null);
  const [loading, setLoading] = useState(!!user);
  const [error, setError] = useState<string | null>(null);
  const [scope, setScope] = useState<string | null>(null);
  const generation = useRef(0);
  const offline = useRef(false);
  const active = useRef(AppState.currentState !== 'background');
  const expiry = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const self = family?.family?.members.find(person => person.self);
  const combined = !!self && scope === self.id;

  const clearFamily = useCallback(() => {
    ++generation.current;
    clearTimeout(expiry.current);
    setReport(null);
    setHistoryMonth(null);
    setFamily(null);
    setScope(null);
    setLoading(false);
    setError(null);
  }, []);

  const refreshFamily = useCallback(async () => {
    if (!user || !active.current) return;
    const ticket = ++generation.current;
    setLoading(true);
    try {
      if (!supabase || offline.current) throw new Error();
      const next = await getFamilyState();
      if (ticket !== generation.current) return;
      const member = next?.family?.members.find(person => person.self);
      let result: FamilyReport | null = null;
      if (scope && scope === member?.id) {
        const response = await supabase.rpc('family_report', historyMonth ? monthWindow(historyMonth) : {});
        if (ticket !== generation.current) return;
        if (response.error || !response.data?.today) throw new Error();
        result = response.data;
      } else {
        setHistoryMonth(null);
        setScope(null);
      }
      setFamily(next);
      setReport(result);
      setError(null);
      clearTimeout(expiry.current);
      // A hung network request must not keep a stale report visible.
      if (result) expiry.current = setTimeout(clearFamily, 35000);
    } catch {
      if (ticket !== generation.current) return;
      clearFamily();
      setError('Family is unavailable. Check your connection and try again.');
    } finally {
      if (ticket === generation.current) setLoading(false);
    }
  }, [user, scope, historyMonth, clearFamily]);

  useEffect(() => {
    if (!user) return;
    const app = AppState.addEventListener('change', next => {
      active.current = next === 'active';
      if (active.current) void refreshFamily();
      else clearFamily();
    });
    const network = addNetworkStateListener(next => {
      const wasOffline = offline.current;
      offline.current = next.isConnected === false || next.isInternetReachable === false;
      if (offline.current) clearFamily();
      else if (wasOffline) void refreshFamily();
    });
    const poll = setInterval(() => {
      if (!offline.current) void refreshFamily();
    }, 20000);
    return () => {
      ++generation.current;
      clearTimeout(expiry.current);
      clearInterval(poll);
      app.remove();
      network.remove();
    };
  }, [user, refreshFamily, clearFamily]);

  useEffect(() => {
    if (state !== 'syncing' || scope) void refreshFamily();
  }, [refreshFamily, scope, state]);

  const browseMonth = useCallback((month: string | null) => {
    if (month === historyMonth) return;
    ++generation.current;
    setReport(null);
    setHistoryMonth(month);
  }, [historyMonth]);

  const showFamily = (enabled: boolean) => {
    ++generation.current;
    setReport(null);
    setHistoryMonth(null);
    setScope(enabled && self ? self.id : null);
  };
  return <FamilyContext.Provider value={{ family, self, loading, error, refreshFamily, clearFamily,
    combined, showFamily, report, historyMonth, browseMonth }}>{children}</FamilyContext.Provider>;
}

export function useFamily() {
  const value = useContext(FamilyContext);
  if (!value) throw new Error('Missing FamilyProvider');
  return value;
}
