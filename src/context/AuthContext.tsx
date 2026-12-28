import type { Session, User } from '@supabase/supabase-js';
import { createContext, type PropsWithChildren, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { offerPasswordSave } from '../../modules/expense-credentials';
import { isCloudConfigured, supabase, verifyPassword } from '../cloud/supabase';

interface AuthResult {
  error: string | null;
  needsEmailConfirmation?: boolean;
}

interface AuthContextValue {
  configured: boolean;
  loading: boolean;
  session: Session | null;
  user: User | null;
  signIn: (email: string, password: string) => Promise<AuthResult>;
  signUp: (email: string, password: string) => Promise<AuthResult>;
  signOut: () => Promise<AuthResult>;
  changePassword: (current: string, password: string) => Promise<AuthResult>;
  offerGuestImport: boolean;
  dismissGuestImport: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: PropsWithChildren) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(isCloudConfigured);
  // The ledger remounts on sign-in. Keep this one-time offer above that boundary.
  const [newAccountId, setNewAccountId] = useState<string | null>(null);

  useEffect(() => {
    if (!supabase) {
      setLoading(false);
      return;
    }

    let mounted = true;
    const { data } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      if (!mounted) return;
      if (!nextSession) setNewAccountId(null);
      setSession(nextSession);
      setLoading(false);
    });

    return () => {
      mounted = false;
      data.subscription.unsubscribe();
    };
  }, []);

  const signIn = useCallback(async (email: string, password: string): Promise<AuthResult> => {
    if (!supabase) return { error: 'Cloud sync is not configured yet.' };
    const { data, error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    if (!error && data.session) await offerPasswordSave(data.user.email || email.trim(), password);
    return { error: error?.message ?? null };
  }, []);

  const signUp = useCallback(async (email: string, password: string): Promise<AuthResult> => {
    if (!supabase) return { error: 'Cloud sync is not configured yet.' };
    const { data, error } = await supabase.auth.signUp({ email: email.trim(), password });
    // With confirmation enabled Supabase may obscure duplicate signups. Only
    // offer a save for a real new account, and never import without a session.
    if (!error && (data.session || data.user?.identities?.length)) {
      await offerPasswordSave(data.user?.email || email.trim(), password);
      if (data.session) setNewAccountId(data.session.user.id);
    }
    return { error: error?.message ?? null, needsEmailConfirmation: !error && !data.session };
  }, []);

  const changePassword = useCallback(async (current: string, password: string): Promise<AuthResult> => {
    const user = session?.user;
    if (!supabase || !user?.email) return { error: 'Sign in again to change your password.' };
    if (!await verifyPassword(user.id, user.email, current)) return { error: 'Check your current password.' };
    const { data: active } = await supabase.auth.getSession();
    if (active.session?.user.id !== user.id) return { error: 'Please sign in again.' };
    const { error } = await supabase.auth.updateUser({ password, current_password: current });
    if (error) {
      if (error.code === 'weak_password') return { error: 'Choose a stronger password.' };
      if (error.code === 'same_password') return { error: 'Choose a different password.' };
      return { error: 'Could not change your password. Sign in again and retry.' };
    }
    await offerPasswordSave(user.email, password);
    return { error: null };
  }, [session?.user]);

  const signOut = useCallback(async (): Promise<AuthResult> => {
    if (!supabase) return { error: null };
    const { error } = await supabase.auth.signOut({ scope: 'local' });
    return { error: error?.message ?? null };
  }, []);

  const value = useMemo<AuthContextValue>(() => ({
    configured: isCloudConfigured,
    loading,
    session,
    user: session?.user ?? null,
    signIn,
    signUp,
    signOut,
    changePassword,
    offerGuestImport: !!newAccountId && newAccountId === session?.user.id,
    dismissGuestImport: () => setNewAccountId(null),
  }), [loading, session, signIn, signOut, signUp, changePassword, newAccountId]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth must be used inside AuthProvider.');
  return value;
}
