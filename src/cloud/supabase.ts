import 'react-native-url-polyfill/auto';
import * as SecureStore from 'expo-secure-store';

import { createClient, processLock, type SupabaseClient } from '@supabase/supabase-js';
import { AppState, Platform } from 'react-native';

const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL?.trim();
const supabasePublishableKey = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim();

export const isCloudConfigured = Boolean(supabaseUrl?.startsWith('https://') && supabasePublishableKey?.startsWith('sb_publishable_'));

// Reauthenticate without replacing the active account or persisting a second session.
export async function verifyPassword(userId: string, email: string, password: string) {
  if (!supabaseUrl || !supabasePublishableKey) return false;
  const verifier = createClient(supabaseUrl, supabasePublishableKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
      storageKey: 'expense-password-check',
    },
  });
  const { data, error } = await verifier.auth.signInWithPassword({ email, password });
  if (error) {
    if (error.code === 'invalid_credentials') return false;
    throw error;
  }
  const { error: signOutError } = await verifier.auth.signOut({ scope: 'local' });
  if (signOutError) throw signOutError;
  return data.user.id === userId;
}

const nativeStorage = {
  getItem: (key: string) => SecureStore.getItemAsync(key),
  setItem: (key: string, value: string) => SecureStore.setItemAsync(key, value),
  removeItem: (key: string) => SecureStore.deleteItemAsync(key),
};

export const supabase: SupabaseClient | null = isCloudConfigured
  ? createClient(supabaseUrl!, supabasePublishableKey!, {
      auth: {
        storage: Platform.OS === 'web' ? globalThis.localStorage : nativeStorage,
        autoRefreshToken: true,
        persistSession: true,
        detectSessionInUrl: false,
        lock: processLock,
      },
    })
  : null;

if (supabase && Platform.OS !== 'web') {
  AppState.addEventListener('change', (state) => {
    if (state === 'active') {
      supabase.auth.startAutoRefresh();
    } else {
      supabase.auth.stopAutoRefresh();
    }
  });
}
