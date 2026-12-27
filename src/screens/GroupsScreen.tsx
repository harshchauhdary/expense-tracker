import { useMemo } from 'react';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { ChevronRight, Plus, Users } from 'lucide-react-native';
import { Action, ScreenHeader, ui } from '../components/Controls';
import { useExpenses } from '../context/ExpenseContext';
import { formatMoney } from '../domain/money';
import type { ExpenseGroup } from '../domain/models';
import { colors, radii } from '../theme';

interface GroupsScreenProps { onCreateGroup: () => void; onOpenGroup: (group: ExpenseGroup) => void }

export function GroupsScreen({ onCreateGroup, onOpenGroup }: GroupsScreenProps) {
  const { expenses, groups } = useExpenses();
  const totals = useMemo(() => {
    const sums = new Map<string, number>();
    for (const expense of expenses) {
      if (expense.groupId && expense.currency === 'CAD') {
        sums.set(expense.groupId, (sums.get(expense.groupId) ?? 0) + expense.amountMinor);
      }
    }
    return sums;
  }, [expenses]);

  return (
    <FlatList data={groups} contentContainerStyle={ui.screen}
      ListHeaderComponent={
        <ScreenHeader title="Groups" subtitle={groups.length ? 'All-time spending by group · CAD only' : undefined}
          addLabel="Create a group" onAdd={groups.length ? onCreateGroup : undefined} />
      }
      ListEmptyComponent={
        <View style={styles.empty}>
          <Users color={colors.accent} size={36} />
          <Text style={styles.emptyTitle}>Track spending together</Text>
          <Text style={styles.body}>Start a ledger for a trip or household. Choose it when adding expenses and invite others with cloud sync.</Text>
          <Action tone="accent" label="Create a group" onPress={onCreateGroup} icon={<Plus size={21} color={colors.primaryDark} />} />
        </View>
      }
      renderItem={({ item: group }) => (
        <Pressable accessibilityRole="button" onPress={() => onOpenGroup(group)}
          style={({ pressed }) => [ui.panel, styles.row, pressed && ui.pressed]}>
          <View style={[styles.avatar, { backgroundColor: group.color + '20' }]}>
            <Users size={21} color={colors.primaryDark} />
          </View>
          <View style={ui.grow}>
            <Text style={styles.name}>{group.name}</Text>
            <Text style={ui.subtitle}>{group.memberCount} member{group.memberCount === 1 ? '' : 's'}</Text>
            <Text style={styles.total}>{formatMoney(totals.get(group.id) ?? 0)}</Text>
          </View>
          <ChevronRight color={colors.inkMuted} size={19} />
        </Pressable>
      )}
    />
  );
}

const styles = StyleSheet.create({
  empty: { backgroundColor: colors.primaryDark, borderRadius: radii.large, padding: 24 },
  emptyTitle: { color: colors.surface, fontSize: 21, fontWeight: '700', marginTop: 20 },
  body: { color: '#D4EBDE', fontSize: 15, lineHeight: 22, marginTop: 8 },
  row: { alignItems: 'center', flexDirection: 'row', gap: 12, marginBottom: 10 },
  avatar: { alignItems: 'center', justifyContent: 'center', width: 44, height: 44, borderRadius: 22 },
  name: { color: colors.ink, fontSize: 16, fontWeight: '700' },
  total: { color: colors.primaryDark, fontSize: 17, fontWeight: '700', marginTop: 6 },
});
