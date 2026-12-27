import { StyleSheet, Text, View } from 'react-native';
import { CategoryBadge } from '../components/CategoryBadge';
import { Sheet, type ModalProps, ui } from '../components/Controls';
import { useExpenses } from '../context/ExpenseContext';
import { toDateKey } from '../domain/date';
import { categoryTotals, formatMoney } from '../domain/money';
import { colors, radii } from '../theme';

export function InsightsModal({ visible, onClose }: ModalProps) {
  const { categories, expenses } = useExpenses();
  if (!visible) return null;
  const now = new Date();
  const today = toDateKey(now);
  const start = today.slice(0, 7) + '-01';
  const monthExpenses = expenses.filter((item) =>
    item.currency === 'CAD' && item.expenseDate >= start && item.expenseDate <= today
  );
  const total = monthExpenses.reduce((sum, expense) => sum + expense.amountMinor, 0);
  const known = new Map(categories.map(item => [item.id, item]));
  const breakdown = Array.from(categoryTotals(monthExpenses)).sort((a, b) => b[1] - a[1]);
  const dailyAverage = Math.round(total / now.getDate());
  const largest = monthExpenses.reduce((maximum, expense) => Math.max(maximum, expense.amountMinor), 0);

  return (
    <Sheet title="Monthly insights" onClose={onClose}>
      <View style={styles.totalCard}>
        <Text style={styles.totalLabel}>{now.toLocaleDateString('en-CA', { month: 'long', year: 'numeric' })}</Text>
        <Text numberOfLines={1} adjustsFontSizeToFit style={styles.totalAmount}>{formatMoney(total)}</Text>
        <Text style={styles.totalLabel}>{monthExpenses.length} transaction{monthExpenses.length === 1 ? '' : 's'} · CAD only</Text>
      </View>
      <View style={styles.metricsRow}>
        {[{ label: 'Daily average', amount: dailyAverage }, { label: 'Largest expense', amount: largest }].map(({ label, amount }) => (
          <View key={label} style={[ui.panel, ui.grow]}>
            <Text style={styles.metricLabel}>{label}</Text>
            <Text numberOfLines={1} adjustsFontSizeToFit style={styles.metricValue}>{formatMoney(amount)}</Text>
          </View>
        ))}
      </View>
      <Text accessibilityRole="header" style={ui.heading}>By category</Text>
      {breakdown.length === 0 && <Text style={ui.subtitle}>Your breakdown will appear after you add an expense this month.</Text>}
      {breakdown.map(([id, amount]) => {
        const category = known.get(id);
        const percent = 100 * amount / total;
        return (
          <View key={id} style={styles.breakdownRow}>
            <CategoryBadge compact category={category} />
            <View style={ui.grow}>
              <View style={styles.labels}>
                <Text style={styles.name}>{category?.name || 'Other'}</Text>
                <Text style={styles.metricLabel}>{formatMoney(amount)} · {percent < 1 ? '<1' : Math.round(percent)}%</Text>
              </View>
              <View style={styles.track}>
                <View style={[styles.bar, { backgroundColor: category?.color ?? colors.primary, width: `${percent}%` }]} />
              </View>
            </View>
          </View>
        );
      })}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  totalCard: { backgroundColor: colors.primaryDark, borderRadius: radii.large, marginBottom: 14, padding: 22 },
  totalLabel: { color: '#D4EBDE', fontSize: 14, fontWeight: '600' },
  totalAmount: { color: colors.surface, fontSize: 38, fontWeight: '800', letterSpacing: -1.2, marginVertical: 12 },
  metricsRow: { flexDirection: 'row', gap: 10, marginBottom: 28 },
  metricLabel: { color: colors.inkMuted, fontSize: 13, fontWeight: '600' },
  metricValue: { color: colors.ink, fontSize: 20, fontWeight: '700', marginTop: 7 },
  breakdownRow: { alignItems: 'center', flexDirection: 'row', gap: 12, marginTop: 16 },
  labels: { flexDirection: 'row', alignItems: 'baseline', flexWrap: 'wrap', gap: 5, justifyContent: 'space-between', marginBottom: 8 },
  name: { color: colors.ink, fontSize: 15, fontWeight: '700' },
  track: { backgroundColor: colors.border, borderRadius: 4, height: 7, overflow: 'hidden' },
  bar: { borderRadius: 4, height: 7 },
});
