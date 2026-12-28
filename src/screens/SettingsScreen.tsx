import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import {
  ChevronRight, FolderInput, KeyRound, LogOut, Pencil, Smartphone, Tags, Users, type LucideIcon,
} from 'lucide-react-native';
import { supabase } from '../cloud/supabase';
import { Action, ErrorNotice, ScreenHeader, Sheet, ui } from '../components/Controls';
import { useExpenses } from '../context/ExpenseContext';
import { useAuth } from '../context/AuthContext';
import { useSync } from '../context/SyncContext';
import { colors, radii, spacing } from '../theme';
import { GuestImportSheet, PasswordSheet, ProfileSheet } from './AccountSheets';

interface SettingsScreenProps { onFamily: () => void; onManageCategories: () => void; onOpenAuth: () => void }

export function GuestImportPrompt() {
  const { offerGuestImport, dismissGuestImport } = useAuth();
  const { hasGuestData, loading, error } = useExpenses();
  useEffect(() => {
    if (offerGuestImport && !loading && !error && !hasGuestData) dismissGuestImport();
  }, [offerGuestImport, loading, error, hasGuestData, dismissGuestImport]);
  return offerGuestImport && hasGuestData ? <GuestImportSheet onClose={dismissGuestImport} /> : null;
}

function SettingRow({ label, icon: Icon, onPress }: { label: string; icon: LucideIcon; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress}
      style={({ pressed }) => [styles.row, styles.item, pressed && ui.pressed]}>
      <Icon color={colors.primary} size={20} />
      <Text style={[styles.itemLabel, ui.grow]}>{label}</Text>
      <ChevronRight color={colors.inkMuted} size={18} />
    </Pressable>
  );
}

export function SettingsScreen({ onFamily, onManageCategories, onOpenAuth }: SettingsScreenProps) {
  const { hasGuestData } = useExpenses();
  const { configured, signOut, user } = useAuth();
  const { state, syncNow } = useSync();
  const [name, setName] = useState<string | null>(null);
  const [sheet, setSheet] = useState<'profile' | 'password' | 'import' | 'signOut' | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!supabase || !user?.id) return;
    const request = new AbortController();
    void supabase.from('profiles').select('display_name').eq('id', user.id)
      .abortSignal(request.signal).maybeSingle().then(({ data }) => {
        if (!request.signal.aborted) setName(data?.display_name?.trim() || '');
      });
    return () => request.abort();
  }, [user?.id]);

  const close = () => setSheet(null);
  const logOut = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const result = await signOut();
      if (result.error) setError('Could not sign out. Please try again.');
    } catch {
      setError('Could not connect. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <ScrollView contentContainerStyle={ui.screen}>
      <ScreenHeader title="Settings" />
      {user ? (
        <Pressable accessibilityRole="button" accessibilityLabel={`Edit profile, ${name || ''} ${user.email || ''}`}
          disabled={name === null} onPress={() => setSheet('profile')}
          style={({ pressed }) => [styles.account, styles.row, pressed && ui.pressed]}>
          <View style={styles.avatar}>
            <Text style={[styles.accountTitle, { color: colors.primaryDark }]}>
              {Array.from(name || user.email || '?')[0].toUpperCase()}
            </Text>
          </View>
          <View style={ui.grow}>
            <Text style={styles.accountTitle}>{name || 'Your profile'}</Text>
            <Text style={styles.detail}>{user.email}</Text>
          </View>
          {name !== null && <Pencil color={colors.surface} size={18} />}
        </Pressable>
      ) : (
        <View style={styles.account}>
          <View style={styles.row}>
            <Smartphone color={colors.accent} />
            <Text style={styles.accountTitle}>Guest</Text>
          </View>
          {configured && <Action tone="accent" onPress={onOpenAuth} label="Sign in or create account" />}
        </View>
      )}
      {user && state === 'error' && (
        <View style={styles.row}>
          <Text accessibilityRole="alert" style={[ui.grow, { color: colors.danger }]}>Sync failed</Text>
          <Pressable accessibilityRole="button" style={ui.link} onPress={() => void syncNow()}>
            <Text style={ui.linkText}>Retry sync</Text>
          </Pressable>
        </View>
      )}
      {notice && <Text accessibilityLiveRegion="polite" style={ui.note}>{notice}</Text>}
      <View style={[ui.panel, styles.menu]}>
        {configured && <SettingRow label="Family" icon={Users} onPress={onFamily} />}
        <SettingRow label="Categories" icon={Tags} onPress={onManageCategories} />
        {user && <>
          <SettingRow label="Change password" icon={KeyRound} onPress={() => { setNotice(null); setSheet('password'); }} />
          {hasGuestData && <SettingRow label="Import guest expenses" icon={FolderInput} onPress={() => setSheet('import')} />}
        </>}
      </View>
      {user && (
        <Pressable accessibilityRole="button" style={[styles.row, styles.logout]} onPress={() => {
          setError(null);
          setSheet('signOut');
        }}>
          <LogOut size={18} color={colors.danger} />
          <Text style={[ui.linkText, { color: colors.danger }]}>Sign out</Text>
        </Pressable>
      )}
      {user && name !== null && sheet === 'profile' && (
        <ProfileSheet name={name} onClose={close} onSave={value => { setName(value); close(); }} />
      )}
      {user && sheet === 'password' && (
        <PasswordSheet onClose={close} onSaved={() => { setNotice('Password updated.'); close(); }} />
      )}
      {user && sheet === 'import' && <GuestImportSheet onClose={close} />}
      {user && sheet === 'signOut' && (
        <Sheet title="Sign out?" busy={busy} onClose={close}>
          <Text style={ui.subtitle}>{user.email}</Text>
          <ErrorNotice message={error} />
          <Action label={busy ? 'Signing out…' : 'Sign out'} disabled={busy} onPress={logOut} tone="danger" />
        </Sheet>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  account: { backgroundColor: colors.primaryDark, borderRadius: radii.large, padding: 20 },
  avatar: { backgroundColor: colors.accent, borderRadius: 22, width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  row: { alignItems: 'center', flexDirection: 'row', gap: 12 },
  accountTitle: { color: colors.surface, fontSize: 18, fontWeight: '700' },
  detail: { color: '#C6DFD3', fontSize: 14, marginTop: 4 },
  menu: { marginTop: spacing.md, paddingVertical: 0 },
  item: { minHeight: 56, paddingVertical: 12 },
  itemLabel: { color: colors.ink, fontSize: 16, fontWeight: '600' },
  logout: { minHeight: 48, marginTop: spacing.md, justifyContent: 'center' },
});
