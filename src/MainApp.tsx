import { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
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
import { CategoriesModal } from './screens/CategoriesModal';
import { formatInviteCode, parseInvite } from './domain/invites';
import { CreateGroupModal } from './screens/CreateGroupModal';
import { ExpensesScreen } from './screens/ExpensesScreen';
import { GroupsScreen } from './screens/GroupsScreen';
import { HomeScreen } from './screens/HomeScreen';
import { InsightsModal } from './screens/InsightsModal';
import { GuestImportPrompt, SettingsScreen } from './screens/SettingsScreen';
import { colors } from './theme';

type Tab = 'home' | 'expenses' | 'groups' | 'settings';

const TABS: Array<{ id: Tab; label: string; icon: LucideIcon }> = [
  { id: 'home', label: 'Home', icon: House },
  { id: 'expenses', label: 'Expenses', icon: ReceiptText },
  { id: 'groups', label: 'Groups', icon: Users },
  { id: 'settings', label: 'Settings', icon: Settings },
];

export function MainApp({ invite, setInvite }: { invite: string | null; setInvite: (value: string | null) => void }) {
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
  const [code, setCode] = useState('');
  const [enterCode, setEnterCode] = useState(false);
  const [joinError, setJoinError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const join = async () => {
    if (!invite || !user || joining) return;
    setJoining(true);
    setJoinError(null);
    try {
      const result = await acceptGroupInvite(invite);
      if (result.status === 'rate_limited') return setJoinError('Too many attempts. Try again in a minute.');
      if (result.status === 'denied') return setJoinError('The owner declined your request.');
      if (!['joined', 'already_member', 'pending'].includes(result.status)) {
        return setJoinError('Invalid or expired invitation. Ask for a new link.');
      }
      setInvite(null);
      setTab('groups');
      if (result.status === 'pending') {
        setMessage('Waiting for owner approval · Your reference: ' + result.requester_ref);
        return;
      }
      const synced = await syncNow();
      setMessage(!synced ? 'Joined. Pull down to refresh.' : result.status === 'already_member' ? 'Already a member' : 'Group joined');
    } catch {
      setJoinError('Could not reach Tallo. Please try again.');
    } finally {
      setJoining(false);
    }
  };

  const free = !authModal && !expenseModal && !categoryModal && !insightsModal && !groupModal && !selectedGroup;
  const closeInvite = () => { setInvite(null); setJoinError(null); setEnterCode(false); setCode(''); };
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
        {tab === 'groups' && <GroupsScreen onJoin={() => setEnterCode(true)} onCreateGroup={() => setGroupModal(true)} onOpenGroup={setSelectedGroup} />}
        {tab === 'settings' && <SettingsScreen onManageCategories={() => setCategoryModal(true)} onOpenAuth={() => setAuthModal(true)} />}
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

      {free && !invite && !enterCode && <GuestImportPrompt />}
      {free && enterCode && !invite && <Sheet title="Join group" onClose={closeInvite}>
        <Text style={ui.label}>Invite code or link</Text>
        <TextInput accessibilityLabel="Invite code or link" autoFocus autoCorrect={false} autoCapitalize="none"
          value={code} onChangeText={value => { setCode(value); setJoinError(null); }}
          maxLength={240} style={ui.input} placeholder="Paste a code or link" placeholderTextColor={colors.inkMuted} />
        <ErrorNotice message={joinError} />
        <Action label="Continue" disabled={!code.trim()} onPress={() => {
          const token = parseInvite(code);
          if (!token) return setJoinError('Enter a 20-character code or a Tallo invite link.');
          setInvite(token);
          setCode('');
          setEnterCode(false);
          setJoinError(null);
        }} />
      </Sheet>}
      {free && invite && <Sheet title="Group invitation" busy={joining} onClose={closeInvite}>
        <Text selectable style={ui.heading}>{formatInviteCode(invite)}</Text>
        <Text style={ui.subtitle}>{user ? 'Joining as ' + user.email + '. The owner may need to approve your request.' : 'Sign in or create an account to join.'}</Text>
        <ErrorNotice message={joinError} />
        <Action label={user ? joining ? 'Joining…' : 'Join group' : 'Sign in'} disabled={joining}
          onPress={() => user ? void join() : setAuthModal(true)} />
      </Sheet>}
      <AddExpenseModal onClose={() => setExpenseModal(false)} visible={expenseModal} />
      <InsightsModal onClose={() => setInsightsModal(false)} visible={insightsModal} />
      <CategoriesModal onClose={() => setCategoryModal(false)} visible={categoryModal} />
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
