import { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Action, ErrorNotice, type ModalProps, Sheet, ui } from '../components/Controls';
import { useExpenses } from '../context/ExpenseContext';
import { toDateKey } from '../domain/date';
import type { RecurrenceFrequency } from '../domain/models';
import { parseAmountToMinorUnits } from '../domain/money';
import { colors } from '../theme';

const recurrenceOptions = [
  ['once', 'Once'], ['daily', 'Daily'], ['weekly', 'Weekly'], ['monthly', 'Monthly'], ['yearly', 'Yearly'],
] as const;

export function AddExpenseModal({ visible, onClose }: ModalProps) {
  return visible ? <ExpenseForm onClose={onClose} /> : null;
}

function ExpenseForm({ onClose }: { onClose: () => void }) {
  const { addExpense, addRecurringSchedule, categories, groups } = useExpenses();
  const available = categories.filter((item) => !item.readOnly && !item.archived);
  const [amount, setAmount] = useState('');
  const [title, setTitle] = useState('');
  const [pickedCategory, setCategoryId] = useState<string | null>(available[0]?.id ?? null);
  const categoryId = pickedCategory ?? available[0]?.id ?? '';
  const [groupId, setGroupId] = useState<string | null>(null);
  const [recurrence, setRecurrence] = useState<'once' | RecurrenceFrequency>('once');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const save = async () => {
    if (saving) return;
    const amountMinor = parseAmountToMinorUnits(amount);
    if (!amountMinor) {
      setError('Enter $0.01 to $21,474,836.47 with up to two decimal places.');
      return;
    }
    if (!available.some((item) => item.id === categoryId)) {
      setError('Choose an available category.');
      return;
    }
    if (groupId && !groups.some((item) => item.id === groupId)) {
      setError('This group is unavailable. Choose another ledger.');
      return;
    }

    setSaving(true);
    setError(null);
    const input = { amountMinor, currency: 'CAD', title: title.trim(), categoryId, groupId, expenseDate: toDateKey(new Date()) };
    try {
      if (recurrence === 'once') await addExpense(input);
      else await addRecurringSchedule({ ...input, frequency: recurrence });
      onClose();
    } catch {
      setError('Could not save this expense. Check your details and try again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Sheet busy={saving} title="New expense" onClose={onClose}>
      <Text style={ui.label}>Amount</Text>
      <View style={styles.amountRow}>
        <Text style={styles.currency}>$</Text>
        <TextInput accessibilityLabel="Amount in Canadian dollars" autoFocus keyboardType="decimal-pad"
          onChangeText={setAmount} placeholder="0.00" placeholderTextColor={colors.inkMuted}
          style={styles.amountInput} value={amount} returnKeyType="done" />
        <Text style={styles.currencyCode}>CAD</Text>
      </View>
      <Text style={ui.label}>Title (optional)</Text>
      <TextInput accessibilityLabel="Title" maxLength={80} onChangeText={setTitle}
        placeholder="What was it for?" placeholderTextColor={colors.inkMuted} style={ui.input} value={title} />

      <Text style={ui.label}>Category</Text>
      <View style={ui.options}>
        {available.map((category) => (
          <Pressable key={category.id} accessibilityRole="radio" accessibilityLabel={category.name}
            accessibilityState={{ checked: category.id === categoryId }} onPress={() => setCategoryId(category.id)}
            style={[ui.option, styles.category, category.id === categoryId && ui.selected]}>
            <Text style={styles.emoji}>{category.icon}</Text>
            <Text style={styles.choice}>{category.name}</Text>
          </Pressable>
        ))}
      </View>

      {!!groups.length && (
        <>
          <Text style={ui.label}>Ledger</Text>
          <View style={ui.options}>
            {[{ id: null, name: 'Personal' }, ...groups].map((group) => (
              <Pressable key={group.id ?? 'personal'} onPress={() => setGroupId(group.id)}
                accessibilityRole="radio" accessibilityState={{ checked: group.id === groupId }}
                style={[ui.option, styles.pill, group.id === groupId && ui.selected]}>
                <Text style={styles.choice}>{group.name}</Text>
              </Pressable>
            ))}
          </View>
          {groupId && <Text style={ui.subtitle}>This expense will be visible to group members.</Text>}
        </>
      )}

      <Text style={ui.label}>Repeats</Text>
      <View style={ui.options}>
        {recurrenceOptions.map(([value, label]) => (
          <Pressable key={value} onPress={() => setRecurrence(value)} accessibilityRole="radio"
            accessibilityState={{ checked: recurrence === value }}
            style={[ui.option, styles.pill, recurrence === value && ui.selected]}>
            <Text style={styles.choice}>{label}</Text>
          </Pressable>
        ))}
      </View>
      {recurrence !== 'once' && (
        <Text style={ui.note}>Starts today. Due expenses are added when the app refreshes. Pause future entries in Expenses.</Text>
      )}
      <ErrorNotice message={error} />
      <Action disabled={saving} onPress={save}
        label={saving ? 'Saving…' : recurrence === 'once' ? 'Add expense' : 'Start recurring expense'} />
    </Sheet>
  );
}

const styles = StyleSheet.create({
  amountRow: { alignItems: 'center', borderBottomColor: colors.border, borderBottomWidth: 1, flexDirection: 'row', paddingBottom: 8 },
  currency: { color: colors.primary, fontSize: 32, fontWeight: '700', marginRight: 5 },
  amountInput: { color: colors.ink, flex: 1, fontSize: 38, fontWeight: '800', letterSpacing: -1, minWidth: 0, padding: 0 },
  currencyCode: { color: colors.inkMuted, fontSize: 14, fontWeight: '700' },
  category: { padding: 8, width: '31%' },
  emoji: { fontSize: 19, marginBottom: 5 },
  choice: { color: colors.ink, fontSize: 13, fontWeight: '600', textAlign: 'center' },
  pill: { paddingHorizontal: 12, paddingVertical: 8, maxWidth: '100%' },
});
