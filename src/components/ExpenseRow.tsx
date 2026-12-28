import { useFamily } from '../context/FamilyContext';
import { ChevronRight } from 'lucide-react-native';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useAuth } from '../context/AuthContext';
import type { Category, Expense } from '../domain/models';
import { formatMoney } from '../domain/money';
import { colors } from '../theme';
import { CategoryBadge } from './CategoryBadge';
import { ui } from './Controls';

interface ExpenseRowProps {
  expense: Expense;
  category?: Category;
  onPress?: () => void;
}

export function ExpenseRow({ expense, category, onPress }: ExpenseRowProps) {
  const { self } = useFamily();
  const { user } = useAuth();
  const title = expense.title || category?.name || 'Expense';
  return (
    <Pressable accessibilityRole={onPress ? 'button' : undefined} disabled={!onPress} onPress={onPress}
      style={({ pressed }) => [ui.panel, styles.row, pressed && ui.pressed]}>
      <CategoryBadge category={category} compact />
      <View style={ui.grow}>
        <View style={styles.heading}>
          <Text numberOfLines={2} style={styles.title}>{title}</Text>
          <Text style={styles.amount}>{formatMoney(expense.amountMinor, expense.currency)}</Text>
        </View>
        <Text style={styles.meta}>
          {expense.expenseDate}{self && expense.familyMembershipId !== self.id ? ' · Private' : ''}{expense.recurringScheduleId ? ' · Recurring' : ''}
        </Text>
        {user && expense.syncStatus === 'pending' && <Text style={styles.meta}>Waiting to sync</Text>}
      </View>
      {onPress && <ChevronRight color={colors.inkMuted} size={17} />}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { alignItems: 'center', flexDirection: 'row', gap: 8, marginBottom: 10, padding: 12 },
  heading: { flexWrap: 'wrap', flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 6 },
  title: { color: colors.ink, fontSize: 15, fontWeight: '700', maxWidth: '100%' },
  meta: { color: colors.inkMuted, fontSize: 13, marginTop: 4 },
  amount: { color: colors.ink, fontSize: 15, fontWeight: '700' },
});
