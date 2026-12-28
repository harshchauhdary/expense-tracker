import { useMemo } from 'react';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { ChevronRight, Plus, Users } from 'lucide-react-native';
import { Action, ScreenHeader, ui } from '../components/Controls';
import { useExpenses } from '../context/ExpenseContext';
import { usePullToRefresh } from '../context/SyncContext';
import { formatMoney } from '../domain/money';
import type { ExpenseGroup } from '../domain/models';
import { colors, radii } from '../theme';

interface GroupsScreenProps { onJoin: () => void; onCreateGroup: () => void; onOpenGroup: (group: ExpenseGroup) => void }

export function GroupsScreen({ onJoin, onCreateGroup, onOpenGroup }: GroupsScreenProps) {
  const refreshControl = usePullToRefresh();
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
    <FlatList data={groups} contentContainerStyle={ui.screen} refreshControl={refreshControl}
      ListHeaderComponent={
        <ScreenHeader title="Groups"
          addLabel="Create a group" onAdd={groups.length ? onCreateGroup : undefined} />
      }
      ListFooterComponent={<Pressable accessibilityRole="button" style={ui.link} onPress={onJoin}>
        <Text style={ui.linkText}>Join group</Text>
      </Pressable>}
      ListEmptyComponent={
        <View style={styles.empty}>
          <Users color={colors.accent} size={36} />
          <Text style={styles.emptyTitle}>No groups yet</Text>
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
  row: { alignItems: 'center', flexDirection: 'row', gap: 12, marginBottom: 10 },
  avatar: { alignItems: 'center', justifyContent: 'center', width: 44, height: 44, borderRadius: 22 },
  name: { color: colors.ink, fontSize: 16, fontWeight: '700' },
  total: { color: colors.primaryDark, fontSize: 17, fontWeight: '700', marginTop: 6 },
});
