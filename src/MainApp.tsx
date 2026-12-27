import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { House, ReceiptText, Settings, Users, type LucideIcon } from 'lucide-react-native';
import { Action, ErrorNotice, Sheet, ui } from './components/Controls';
import { useExpenses } from './context/ExpenseContext';
import { AddExpenseModal } from './screens/AddExpenseModal';
import { AuthModal } from './screens/AuthModal';
import { GroupDetailsModal } from './screens/GroupDetailsModal';
import { acceptGroupInvite } from './cloud/groupInvites';
import { useAuth } from './context/AuthContext';
import { useSync } from './context/SyncContext';
import type { ExpenseGroup } from './domain/models';
import { CreateCategoryModal } from './screens/CreateCategoryModal';
import { CreateGroupModal } from './screens/CreateGroupModal';
import { ExpensesScreen } from './screens/ExpensesScreen';
import { GroupsScreen } from './screens/GroupsScreen';
import { HomeScreen } from './screens/HomeScreen';
import { InsightsModal } from './screens/InsightsModal';
import { SettingsScreen } from './screens/SettingsScreen';
import { colors } from './theme';

type Tab = 'home' | 'expenses' | 'groups' | 'settings';

const TABS: Array<{ id: Tab; label: string; icon: LucideIcon }> = [
  { id: 'home', label: 'Home', icon: House },
  { id: 'expenses', label: 'Expenses', icon: ReceiptText },
  { id: 'groups', label: 'Groups', icon: Users },
  { id: 'settings', label: 'Settings', icon: Settings },
];

export function MainApp({ invite, clearInvite }: { invite: string | null; clearInvite: () => void }) {
  const { error, refresh } = useExpenses();
  const { user } = useAuth();
  const { syncNow } = useSync();
  const [tab, setTab] = useState<Tab>('home');
  const [expenseModal, setExpenseModal] = useState(false);
  const [insightsModal, setInsightsModal] = useState(false);
  const [categoryModal, setCategoryModal] = useState(false);
  const [groupModal, setGroupModal] = useState(false);
  const [authModal, setAuthModal] = useState(false);
  const [selectedGroup, setSelectedGroup] = useState<ExpenseGroup | null>(null);
  const [joining, setJoining] = useState(false);
  const [joinError, setJoinError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const join = async () => {
    if (!invite || !user || joining) return;
    setJoining(true);
    setJoinError(null);
    try {
      await acceptGroupInvite(invite);
      clearInvite();
      setTab('groups');
      const synced = await syncNow();
      setMessage(synced ? 'Group joined' : 'Joined. Retry sync in Settings to load the group.');
    } catch {
      setJoinError('Check your connection and confirm that the invitation is current and matches your verified email.');
    } finally {
      setJoining(false);
    }
  };

  const showInvite = invite && !authModal && !expenseModal && !categoryModal && !insightsModal && !groupModal && !selectedGroup;
  return (
    <SafeAreaView style={styles.app}>
      {error && <Pressable accessibilityRole="button" onPress={() => void refresh()}>
        <Text style={ui.note}>Unable to load expenses. Tap to retry.</Text>
      </Pressable>}
      {message && <Pressable accessibilityRole="button" onPress={() => setMessage(null)}>
        <Text accessibilityLiveRegion="polite" style={ui.note}>{message}   ×</Text>
      </Pressable>}
      <View style={styles.screen}>
        {tab === 'home' && <HomeScreen onAddExpense={() => setExpenseModal(true)} onOpenInsights={() => setInsightsModal(true)} />}
        {tab === 'expenses' && <ExpensesScreen onAddExpense={() => setExpenseModal(true)} />}
        {tab === 'groups' && <GroupsScreen onCreateGroup={() => setGroupModal(true)} onOpenGroup={setSelectedGroup} />}
        {tab === 'settings' && <SettingsScreen onAddCategory={() => setCategoryModal(true)} onOpenAuth={() => setAuthModal(true)} />}
      </View>

      <View style={styles.navigation}>
        {TABS.map((item) => {
          const selected = item.id === tab;
          return (
            <Pressable accessibilityLabel={item.label} accessibilityRole="tab" accessibilityState={{ selected }} key={item.id} onPress={() => setTab(item.id)} style={styles.tab}>
              <item.icon size={22} color={selected ? colors.primaryDark : colors.inkMuted} strokeWidth={selected ? 2.5 : 1.8} />
              <Text style={[styles.tabLabel, selected && styles.tabLabelSelected]}>{item.label}</Text>
            </Pressable>
          );
        })}
      </View>

      {showInvite && <Sheet title="Group invitation" busy={joining} onClose={() => { clearInvite(); setJoinError(null); }}>
        <Text style={ui.heading}>{user ? 'Join this shared ledger?' : 'Sign in to review this invitation'}</Text>
        <Text style={ui.subtitle}>{user ? 'Joining as ' + user.email + '. Members can see expenses you add to this group. Personal entries stay private.' : 'Use the email address that received the invitation.'}</Text>
        <ErrorNotice message={joinError} />
        <Action label={user ? joining ? 'Joining…' : 'Join group' : 'Sign in'} disabled={joining}
          onPress={() => user ? void join() : setAuthModal(true)} />
      </Sheet>}
      <AddExpenseModal onClose={() => setExpenseModal(false)} visible={expenseModal} />
      <InsightsModal onClose={() => setInsightsModal(false)} visible={insightsModal} />
      <CreateCategoryModal onClose={() => setCategoryModal(false)} visible={categoryModal} />
      <CreateGroupModal onClose={() => setGroupModal(false)} visible={groupModal} />
      <AuthModal onClose={() => setAuthModal(false)} visible={authModal} />
      <GroupDetailsModal group={selectedGroup} onClose={() => setSelectedGroup(null)} onOpenAuth={() => { setSelectedGroup(null); setAuthModal(true); }} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  app: { backgroundColor: colors.background, flex: 1 },
  screen: { flex: 1, maxWidth: 580, width: '100%', alignSelf: 'center' },
  navigation: {
    backgroundColor: colors.surface, borderTopColor: colors.border, borderTopWidth: 1,
    flexDirection: 'row', paddingVertical: 6, maxWidth: 580, width: '100%', alignSelf: 'center',
  },
  tab: { alignItems: 'center', justifyContent: 'center', minHeight: 54, flex: 1, gap: 4 },
  tabLabel: { color: colors.inkMuted, fontSize: 12, fontWeight: '600' },
  tabLabelSelected: { color: colors.primaryDark, fontWeight: '800' },
});
