import { useFamily } from '../context/FamilyContext';
import { FamilyExpenses } from './FamilyExpenses';
import { ScopeSwitch, ShareToggle } from '../components/FamilyControls';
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
  const { combined } = useFamily();
  return combined ? <FamilyExpenses onAddExpense={onAddExpense} /> : <PersonalExpenses onAddExpense={onAddExpense} />;
}

function PersonalExpenses({ onAddExpense }: ExpensesScreenProps) {
  const { self } = useFamily();
  const { categories, deleteExpense, expenses, recurringSchedules: schedules, setSchedulePaused,
    setExpenseShared, setScheduleShared } = useExpenses();
  const refreshControl = usePullToRefresh();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const categoryMap = useMemo(() => new Map(categories.map(item => [item.id, item])), [categories]);
  const selected = selectedId ? expenses.find(item => item.id === selectedId) : null;

  const share = async (id: string, value: boolean, future = false) => {
    if (!self || busy) return;
    setError(null);
    setBusy(true);
    try {
      await (future ? setScheduleShared : setExpenseShared)(id, value, self.id);
    } catch {
      setError('Could not update sharing. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!selected || busy) return;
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
      <FlatList data={expenses} contentContainerStyle={ui.screen} refreshControl={refreshControl}
        ListHeaderComponent={
          <>
            <ScreenHeader title="Expenses" onAdd={onAddExpense} addLabel="Add expense" />
            <ScopeSwitch />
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
                        </Text>
                        <Text style={styles.amount}>{formatMoney(schedule.amountMinor, schedule.currency)}</Text>
                        <ShareToggle future disabled={busy} value={!!self && schedule.familyMembershipId === self.id}
                          onChange={next => void share(schedule.id, next, true)} />
                      </View>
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
          <ExpenseRow category={categoryMap.get(item.categoryId)} expense={item}
            onPress={() => { setSelectedId(item.id); setError(null); setConfirmDelete(false); }} />
        )}
      />
      {selected && (
        <Sheet title="Expense details" busy={busy} onClose={() => { setSelectedId(null); setError(null); }}>
          <Text style={ui.title}>{formatMoney(selected.amountMinor, selected.currency)}</Text>
          {!!selected.title && <Text style={ui.label}>{selected.title}</Text>}
          <Text style={ui.subtitle}>{categoryMap.get(selected.categoryId)?.name || 'Other'} · {selected.expenseDate}</Text>
          {self && Date.parse(selected.createdAt) >= Date.parse(self.joined_at) &&
            <ShareToggle disabled={busy} value={selected.familyMembershipId === self.id}
              onChange={next => void share(selected.id, next)} />}
          {confirmDelete && (
            <Text style={ui.note}>
              Delete this expense?
              {selected.recurringScheduleId ? ' This will not stop future entries.' : ''}
            </Text>
          )}
          <ErrorNotice message={error} />
          <Action tone="danger" disabled={busy} onPress={confirmDelete ? remove : () => setConfirmDelete(true)}
            label={confirmDelete ? 'Confirm deletion' : 'Delete expense'} />
          {confirmDelete && (
            <Pressable accessibilityRole="button" style={ui.link} disabled={busy}
              onPress={() => { setError(null); setConfirmDelete(false); }}>
              <Text style={ui.linkText}>Cancel</Text>
            </Pressable>
          )}
        </Sheet>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  sectionTitle: { color: colors.ink, fontSize: 18, fontWeight: '700', marginBottom: 12 },
  recurring: { alignItems: 'center', backgroundColor: colors.primarySoft, flexDirection: 'row', gap: 10, marginBottom: 10, padding: 12 },
  name: { color: colors.ink, fontSize: 15, fontWeight: '700' },
  amount: { color: colors.ink, fontSize: 15, fontWeight: '700', marginTop: 5 },
  history: { marginTop: 16 },
});
