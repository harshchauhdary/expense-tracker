import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { House, ReceiptText, Settings, type LucideIcon } from 'lucide-react-native';
import { ui } from './components/Controls';
import { useFamily } from './context/FamilyContext';
import { useExpenses } from './context/ExpenseContext';
import { AddExpenseModal } from './screens/AddExpenseModal';
import { AuthModal } from './screens/AuthModal';
import { FamilyModal } from './screens/FamilyModal';
import { CategoriesModal } from './screens/CategoriesModal';
import { ExpensesScreen } from './screens/ExpensesScreen';
import { HomeScreen } from './screens/HomeScreen';
import { InsightsModal } from './screens/InsightsModal';
import { GuestImportPrompt, SettingsScreen } from './screens/SettingsScreen';
import { colors } from './theme';

type Tab = 'home' | 'expenses' | 'settings';

const TABS: Array<{ id: Tab; label: string; icon: LucideIcon }> = [
  { id: 'home', label: 'Home', icon: House },
  { id: 'expenses', label: 'Expenses', icon: ReceiptText },
  { id: 'settings', label: 'Settings', icon: Settings },
];

export function MainApp({ invite, setInvite }: { invite: string | null; setInvite: (value: string | null) => void }) {
  const { error, refresh } = useExpenses();
  const [tab, setTab] = useState<Tab>('home');
  const [expenseModal, setExpenseModal] = useState(false);
  const { combined, browseMonth } = useFamily();
  const [insightsScope, setInsightsScope] = useState<boolean | null>(null);
  const insightsModal = insightsScope === combined;
  useEffect(() => { setInsightsScope(null); }, [combined]);
  const [categoryModal, setCategoryModal] = useState(false);
  const [familyModal, setFamilyModal] = useState(false);
  const [authModal, setAuthModal] = useState(false);
  const free = !authModal && !expenseModal && !categoryModal && !insightsModal;
  return (
    <SafeAreaView style={styles.app}>
      {error && <Pressable accessibilityRole="button" onPress={() => void refresh()}>
        <Text style={ui.note}>Unable to load expenses. Tap to retry.</Text>
      </Pressable>}
      <View style={styles.screen}>
        {tab === 'home' && <HomeScreen onAddExpense={() => setExpenseModal(true)} onOpenInsights={() => setInsightsScope(combined)} />}
        {tab === 'expenses' && <ExpensesScreen onAddExpense={() => setExpenseModal(true)} />}
        {tab === 'settings' && <SettingsScreen onFamily={() => setFamilyModal(true)} onManageCategories={() => setCategoryModal(true)} onOpenAuth={() => setAuthModal(true)} />}
      </View>

      <View style={styles.navigation}>
        {TABS.map((item) => {
          const selected = item.id === tab;
          return (
            <Pressable accessibilityLabel={item.label} accessibilityRole="tab" accessibilityState={{ selected }} key={item.id} onPress={() => { if (item.id !== tab) browseMonth(null); setTab(item.id); }} style={styles.tab}>
              <item.icon size={22} color={selected ? colors.primaryDark : colors.inkMuted} strokeWidth={selected ? 2.5 : 1.8} />
              <Text style={[styles.tabLabel, selected && styles.tabLabelSelected]}>{item.label}</Text>
            </Pressable>
          );
        })}
      </View>

      {free && !invite && !familyModal && <GuestImportPrompt />}
      <FamilyModal visible={free && (familyModal || !!invite)} invite={invite}
        clearInvite={() => { setFamilyModal(true); setInvite(null); }}
        onClose={() => { setFamilyModal(false); setInvite(null); }}
        onOpenAuth={() => { setFamilyModal(false); setAuthModal(true); }} />
      <AddExpenseModal onClose={() => setExpenseModal(false)} visible={expenseModal} />
      <InsightsModal onClose={() => setInsightsScope(null)} visible={insightsModal} />
      <CategoriesModal onClose={() => setCategoryModal(false)} visible={categoryModal} />
      <AuthModal onClose={() => setAuthModal(false)} visible={authModal} />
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
