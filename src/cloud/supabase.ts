import 'react-native-url-polyfill/auto';
import 'expo-sqlite/localStorage/install';
import * as SecureStore from 'expo-secure-store';

import { createClient, processLock, type SupabaseClient } from '@supabase/supabase-js';
import { AppState, Platform } from 'react-native';

const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL?.trim();
const supabasePublishableKey = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim();

export const isCloudConfigured = Boolean(supabaseUrl?.startsWith('https://') && supabasePublishableKey?.startsWith('sb_publishable_'));

// Older native builds persisted the session in SQLite. Migrate only the
// requested Supabase key, and never fall back to writing plaintext tokens.
const nativeStorage = {
  async getItem(key: string) {
    const saved = await SecureStore.getItemAsync(key);
    if (saved !== null) return saved;
    const legacy = globalThis.localStorage.getItem(key);
    if (legacy !== null) {
      await SecureStore.setItemAsync(key, legacy);
      globalThis.localStorage.removeItem(key);
    }
    return legacy;
  },
  async setItem(key: string, value: string) {
    await SecureStore.setItemAsync(key, value);
    globalThis.localStorage.removeItem(key);
  },
  async removeItem(key: string) {
    globalThis.localStorage.removeItem(key);
    await SecureStore.deleteItemAsync(key);
  },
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
