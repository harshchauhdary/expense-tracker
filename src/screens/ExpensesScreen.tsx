import { useMemo, useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { Repeat } from 'lucide-react-native';
import { Action, ErrorNotice, ScreenHeader, Sheet, ui } from '../components/Controls';
import { EmptyState } from '../components/EmptyState';
import { ExpenseRow } from '../components/ExpenseRow';
import { useExpenses } from '../context/ExpenseContext';
import { usePullToRefresh } from '../context/SyncContext';
import { formatMoney } from '../domain/money';
import { colors } from '../theme';

interface ExpensesScreenProps { onAddExpense: () => void }

export function ExpensesScreen({ onAddExpense }: ExpensesScreenProps) {
  const { categories, deleteExpense, expenses, groups, recurringSchedules, setSchedulePaused } = useExpenses();
  const refreshControl = usePullToRefresh();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<string | null | undefined>(undefined);
  const categoryMap = useMemo(() => new Map(categories.map(item => [item.id, item])), [categories]);
  const groupMap = useMemo(() => new Map(groups.map(item => [item.id, item])), [groups]);
  const ledger = filter && !groupMap.has(filter) ? undefined : filter;
  const entries = ledger === undefined ? expenses : expenses.filter(item => item.groupId === ledger);
  const schedules = ledger === undefined ? recurringSchedules : recurringSchedules.filter(item => item.groupId === ledger);
  const selected = selectedId ? expenses.find(item => item.id === selectedId) : null;

  const remove = async () => {
    if (!selected || selected.readOnly || busy) return;
    setBusy(true);
    try {
      await deleteExpense(selected.id);
      setSelectedId(null);
    } catch {
      setError('Could not delete this expense. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <FlatList data={entries} contentContainerStyle={ui.screen} refreshControl={refreshControl}
        ListHeaderComponent={
          <>
            <ScreenHeader title="Expenses" onAdd={onAddExpense} addLabel="Add expense" />
            {!!groups.length && (
              <View style={[ui.options, styles.filters]}>
                {[{ id: undefined, name: 'All' }, { id: null, name: 'Personal' }, ...groups].map(item => (
                  <Pressable key={String(item.id)} accessibilityRole="radio" accessibilityState={{ checked: item.id === ledger }}
                    onPress={() => setFilter(item.id)} style={[ui.option, styles.filter, ledger === item.id && ui.selected]}>
                    <Text style={ui.linkText}>{item.name}</Text>
                  </Pressable>
                ))}
              </View>
            )}
            {schedules.length > 0 && (
              <>
                <Text accessibilityRole="header" style={styles.sectionTitle}>Recurring</Text>
                {schedules.map((schedule) => {
                  const name = schedule.title || categoryMap.get(schedule.categoryId)?.name || 'Recurring expense';
                  const action = schedule.paused ? 'Resume' : 'Pause';
                  return (
                    <View key={schedule.id} style={[ui.panel, styles.recurring]}>
                      <Repeat color={colors.primary} size={19} />
                      <View style={ui.grow}>
                        <Text style={styles.name}>{name}</Text>
                        <Text style={ui.subtitle}>
                          {schedule.frequency}{schedule.paused ? ' · Paused' : ' · Next ' + schedule.nextOccurrence}
                          {schedule.groupId && ' · ' + (groupMap.get(schedule.groupId)?.name || 'Group')}
                        </Text>
                        <Text style={styles.amount}>{formatMoney(schedule.amountMinor, schedule.currency)}</Text>
                      </View>
                      {!schedule.readOnly && (
                        <Pressable style={ui.link} accessibilityRole="button" accessibilityLabel={action + ' ' + name}
                          disabled={busy} onPress={async () => {
                            setError(null);
                            setBusy(true);
                            try {
                              await setSchedulePaused(schedule.id, !schedule.paused);
                            } catch {
                              setError('Could not update this schedule. Please try again.');
                            } finally {
                              setBusy(false);
                            }
                          }}>
                          <Text style={ui.linkText}>{action}</Text>
                        </Pressable>
                      )}
                    </View>
                  );
                })}
                {!selected && <ErrorNotice message={error} />}
                <Text accessibilityRole="header" style={[styles.sectionTitle, styles.history]}>History</Text>
              </>
            )}
          </>
        }
        ListEmptyComponent={<EmptyState emoji="🧾" title="No expenses yet" message="Use the plus button to record an expense." />}
        renderItem={({ item }) => (
          <ExpenseRow category={categoryMap.get(item.categoryId)} expense={item} group={groupMap.get(item.groupId ?? '')}
            onPress={() => { setSelectedId(item.id); setError(null); setConfirmDelete(false); }} />
        )}
      />
      {selected && (
        <Sheet title="Expense details" busy={busy} onClose={() => { setSelectedId(null); setError(null); }}>
          <Text style={ui.title}>{formatMoney(selected.amountMinor, selected.currency)}</Text>
          {!!selected.title && <Text style={ui.label}>{selected.title}</Text>}
          <Text style={ui.subtitle}>{categoryMap.get(selected.categoryId)?.name || 'Other'} · {selected.expenseDate}</Text>
          <Text style={ui.subtitle}>{selected.groupId ? groupMap.get(selected.groupId)?.name || 'Group' : 'Personal'}</Text>
          {selected.readOnly ? <Text style={ui.note}>Only the person who added this expense can delete it.</Text> : (
            <>
              {confirmDelete && (
                <Text style={ui.note}>
                  Remove this expense from the ledger{selected.groupId ? ' for everyone in this group' : ''}?
                  {selected.recurringScheduleId ? ' This will not stop future entries.' : ''}
                </Text>
              )}
              <ErrorNotice message={error} />
              <Action tone="danger" disabled={busy} onPress={confirmDelete ? remove : () => setConfirmDelete(true)}
                label={busy ? 'Deleting…' : confirmDelete ? 'Confirm deletion' : 'Delete expense'} />
              {confirmDelete && (
                <Pressable accessibilityRole="button" style={ui.link} disabled={busy}
                  onPress={() => { setError(null); setConfirmDelete(false); }}>
                  <Text style={ui.linkText}>Cancel</Text>
                </Pressable>
              )}
            </>
          )}
        </Sheet>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  filters: { marginBottom: 20 },
  filter: { paddingHorizontal: 12, maxWidth: '100%' },
  sectionTitle: { color: colors.ink, fontSize: 18, fontWeight: '700', marginBottom: 12 },
  recurring: { alignItems: 'center', backgroundColor: colors.primarySoft, flexDirection: 'row', gap: 10, marginBottom: 10, padding: 12 },
  name: { color: colors.ink, fontSize: 15, fontWeight: '700' },
  amount: { color: colors.ink, fontSize: 15, fontWeight: '700', marginTop: 5 },
  history: { marginTop: 16 },
});
