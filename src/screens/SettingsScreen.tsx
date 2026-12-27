import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Cloud, Plus, Smartphone } from 'lucide-react-native';
import { Action, ErrorNotice, ScreenHeader, Sheet, ui } from '../components/Controls';
import { useExpenses } from '../context/ExpenseContext';
import { useAuth } from '../context/AuthContext';
import { useSync } from '../context/SyncContext';
import { colors, radii } from '../theme';

interface SettingsScreenProps { onAddCategory: () => void; onOpenAuth: () => void }

export function SettingsScreen({ onAddCategory, onOpenAuth }: SettingsScreenProps) {
  const { categories, hasGuestData, importGuestData } = useExpenses();
  const { configured, signOut, user } = useAuth();
  const { lastSyncedAt, state, syncNow } = useSync();
  const [busy, setBusy] = useState(false);
  const [confirmImport, setConfirmImport] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const syncing = state === 'syncing';

  const run = async (action: 'sync' | 'import' | 'signOut') => {
    if (busy || !user) return;
    setBusy(true);
    setError(null);
    try {
      if (action === 'import') {
        await importGuestData();
        setConfirmImport(false);
      } else if (action === 'sync') {
        await syncNow();
      } else {
        const result = await signOut();
        if (result.error) setError('Could not sign out. Please try again.');
      }
    } catch {
      setError(action === 'import' ? 'Could not import guest records. Please try again.' : 'Could not connect. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <ScrollView contentContainerStyle={ui.screen}>
      <ScreenHeader title="Settings" />
      <View style={styles.account}>
        <View style={styles.row}>
          {user ? <Cloud color={colors.accent} /> : <Smartphone color={colors.accent} />}
          <View style={ui.grow}>
            <Text style={styles.accountTitle}>{user?.email || (user ? 'Your account' : 'Guest ledger')}</Text>
            <Text style={styles.detail} accessibilityLiveRegion="polite">
              {!user ? 'Saved on this device only' : syncing ? 'Syncing…' : state === 'error' ? 'Sync failed. Check your connection and retry.'
                : lastSyncedAt ? 'Last synced ' + lastSyncedAt.toLocaleString() : 'Ready to sync'}
            </Text>
          </View>
        </View>
        {configured && (
          <Action tone="accent" disabled={busy || syncing} onPress={user ? () => run('sync') : onOpenAuth}
            label={user ? (state === 'error' ? 'Retry sync' : 'Sync now') : 'Connect cloud sync'} />
        )}
      </View>
      {user && (
        <View style={styles.row}>
          {hasGuestData && (
            <Pressable accessibilityRole="button" disabled={busy} style={ui.link}
              onPress={() => { setError(null); setConfirmImport(true); }}>
              <Text style={ui.linkText}>Import guest data</Text>
            </Pressable>
          )}
          <Pressable accessibilityRole="button" disabled={busy} style={ui.link} onPress={() => run('signOut')}>
            <Text style={[ui.linkText, { color: colors.danger }]}>Sign out</Text>
          </Pressable>
        </View>
      )}
      {!confirmImport && <ErrorNotice message={error} />}
      {user && confirmImport && (
        <Sheet title="Import guest data?" onClose={() => { setConfirmImport(false); setError(null); }} busy={busy}>
          <Text style={ui.subtitle}>This permanently moves all guest records on this device to {user.email || 'your account'} for cloud sync. They will no longer appear when signed out. Only import records that belong to you.</Text>
          <ErrorNotice message={error} />
          <Action label={busy ? 'Importing…' : 'Move records to my account'} disabled={busy} onPress={() => run('import')} />
        </Sheet>
      )}

      <View style={[styles.row, styles.section]}>
        <Text accessibilityRole="header" style={[ui.heading, ui.grow]}>Categories</Text>
        <Pressable accessibilityRole="button" accessibilityLabel="Add category" onPress={onAddCategory} style={[ui.link, styles.row]}>
          <Plus color={colors.primary} size={18} />
          <Text style={ui.linkText}>Add</Text>
        </Pressable>
      </View>
      <View style={ui.options}>
        {categories.filter((item) => !item.readOnly && !item.archived).map((category) => (
          <View key={category.id} style={[ui.panel, styles.category]}>
            <View style={[styles.icon, { backgroundColor: category.color + '20' }]}><Text style={styles.emoji}>{category.icon}</Text></View>
            <Text style={styles.categoryName}>{category.name}</Text>
          </View>
        ))}
      </View>

      <Text accessibilityRole="header" style={[ui.heading, styles.section]}>Ledger details</Text>
      <View style={ui.panel}>
        <Text style={ui.subtitle}>Totals include Canadian dollars (CAD) only.</Text>
        <Text style={ui.subtitle}>Weeks start on Monday · Device local time</Text>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  account: { backgroundColor: colors.primaryDark, borderRadius: radii.large, padding: 20 },
  row: { alignItems: 'center', flexDirection: 'row', gap: 8, flexWrap: 'wrap', justifyContent: 'space-between' },
  accountTitle: { color: colors.surface, fontSize: 17, fontWeight: '700' },
  detail: { color: '#C6DFD3', fontSize: 14, marginTop: 5 },
  section: { marginTop: 22, marginBottom: 10 },
  category: { alignItems: 'center', padding: 8, width: '31%' },
  icon: { alignItems: 'center', borderRadius: 18, height: 36, justifyContent: 'center', marginBottom: 7, width: 36 },
  emoji: { fontSize: 17 },
  categoryName: { color: colors.ink, fontSize: 13, fontWeight: '600', textAlign: 'center' },
});
