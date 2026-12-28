import { fromDateKey } from '../domain/date';
import { useFamily } from '../context/FamilyContext';
import { summarizeFamily } from '../domain/familyReport';
import { ScopeSwitch } from '../components/FamilyControls';
import { CalendarDays, ChartNoAxesColumn, ChevronRight, Plus, Sun } from 'lucide-react-native';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import { Action, ui } from '../components/Controls';
import { useExpenses } from '../context/ExpenseContext';
import { usePullToRefresh } from '../context/SyncContext';
import { formatMoney, spendingSummary } from '../domain/money';
import { colors, radii } from '../theme';

interface HomeScreenProps {
  onAddExpense: () => void;
  onOpenInsights: () => void;
}

function Landscape() {
  return (
    <View style={styles.art} pointerEvents="none" accessibilityElementsHidden>
      <Svg viewBox="0 0 220 200" width="220" height="200">
        <Circle cx="159" cy="55" r="27" fill={colors.accent} />
        <Path d="M0 200Q92 144 135 104T220 73V200Z" fill="#21684E" />
        <Path d="M0 200C106 188 165 108 220 120V200Z" fill="#398562" />
        <Path d="M0 200Q108 189 145 172T220 150V200Z" fill="#63AA76" />
      </Svg>
    </View>
  );
}

export function HomeScreen({ onAddExpense, onOpenInsights }: HomeScreenProps) {
  const { expenses, loading: personalLoading } = useExpenses();
  const { family, combined, report } = useFamily();
  const loading = combined ? !report : personalLoading;
  const now = combined && report ? fromDateKey(report.today) : new Date();
  const summary = combined && report ? summarizeFamily(report).summary : spendingSummary(expenses.filter(item => item.currency === 'CAD'), now);
  const month = now.toLocaleDateString('en-CA', { month: 'long', year: 'numeric' });
  const day = now.toLocaleDateString('en-CA', { weekday: 'long', month: 'short', day: 'numeric' });
  const refreshControl = usePullToRefresh();

  return (
    <ScrollView contentContainerStyle={ui.screen} refreshControl={refreshControl}>
      <Text style={styles.date}>{day}</Text>
      <Text accessibilityRole="header" style={[ui.title, styles.title]}>{combined ? family?.family?.name : 'Your spending'}</Text>
      <ScopeSwitch />
      <View style={styles.monthCard}>
        <Landscape />
        <Text style={styles.monthLabel}>{month}</Text>
        <Text adjustsFontSizeToFit numberOfLines={1} style={styles.monthAmount}>
          {loading ? '—' : formatMoney(summary.month)}
        </Text>
      </View>
      <View style={styles.metrics}>
        {[
          { label: 'This week', value: summary.week, Icon: CalendarDays },
          { label: 'Today', value: summary.day, Icon: Sun },
        ].map(({ label, value, Icon }) => (
          <View key={label} style={[ui.panel, ui.grow, styles.metric]}>
            <Icon size={21} color={colors.primary} />
            <Text style={styles.label}>{label}</Text>
            <Text adjustsFontSizeToFit numberOfLines={1} style={styles.amount}>{loading ? '—' : formatMoney(value)}</Text>
          </View>
        ))}
      </View>

      <Action label="Add expense" tone="accent" onPress={onAddExpense}
        icon={<Plus color={colors.primaryDark} size={21} strokeWidth={2.5} />} />
      <Pressable accessibilityRole="button" disabled={loading} onPress={onOpenInsights}
        style={({ pressed }) => [styles.insights, pressed && ui.pressed]}>
        <View style={styles.chart}><ChartNoAxesColumn color={colors.primary} size={23} /></View>
        <View style={ui.grow}>
          <Text style={styles.insightTitle}>Monthly insights</Text>
        </View>
        <ChevronRight color={colors.primary} size={20} />
      </Pressable>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  date: { color: colors.primary, fontSize: 14, fontWeight: '600', marginBottom: 5 },
  title: { marginBottom: 22 },
  monthCard: { backgroundColor: colors.primaryDark, borderRadius: radii.large, overflow: 'hidden', padding: 24, minHeight: 156, justifyContent: 'center' },
  art: { position: 'absolute', right: 0, bottom: 0 },
  monthLabel: { color: '#D4EBDE', fontSize: 16, fontWeight: '600', maxWidth: '76%' },
  monthAmount: { color: colors.surface, fontSize: 44, fontWeight: '800', letterSpacing: -1.5, marginTop: 21, maxWidth: '78%' },
  metrics: { flexDirection: 'row', gap: 12, marginTop: 14 },
  metric: { paddingHorizontal: 14 },
  label: { color: colors.inkMuted, fontSize: 14, fontWeight: '600', marginTop: 16 },
  amount: { color: colors.ink, fontSize: 25, fontWeight: '800', letterSpacing: -0.7, marginTop: 4 },
  insights: { alignItems: 'center', flexDirection: 'row', gap: 12, marginTop: 16, paddingVertical: 12 },
  chart: { backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center', borderRadius: 14, width: 44, height: 44 },
  insightTitle: { color: colors.ink, fontSize: 16, fontWeight: '700' },
});
