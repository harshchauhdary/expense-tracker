import { useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { ScreenHeader, ui } from '../components/Controls';
import { ScopeSwitch } from '../components/FamilyControls';
import { useFamily } from '../context/FamilyContext';
import { usePullToRefresh } from '../context/SyncContext';
import { summarizeFamily } from '../domain/familyReport';
import { formatMoney } from '../domain/money';
import { colors } from '../theme';

export function FamilyExpenses({ onAddExpense }: { onAddExpense: () => void }) {
  const { family, report } = useFamily();
  const refreshControl = usePullToRefresh();
  const [member, select] = useState('');
  const people = new Map(family?.family?.members.map(m => [m.id, m.self ? 'You' : m.name]));
  const filter = people.has(member) ? member : '';
  const monthly = report && summarizeFamily(report, new Date());
  const rows = monthly?.transactions.filter(t => !filter || t.member_id === filter) ?? [];
  const shown = rows.reduce((sum, row) => sum + row.amount_minor, 0);
  const total = filter ? monthly?.members.get(filter) ?? 0 : monthly?.summary.month;
  return <FlatList keyExtractor={item => item.member_id + ':' + item.id} contentContainerStyle={ui.screen} refreshControl={refreshControl} data={rows}
    ListHeaderComponent={<>
      <ScreenHeader title="Expenses" onAdd={onAddExpense} addLabel="Add expense" />
      <ScopeSwitch />
      <View style={ui.options}>
        {Array.from(new Map([['', 'Everyone'], ...people])).map(([id, name]) => (
          <Pressable key={id} accessibilityRole="radio" accessibilityState={{ checked: filter === id }}
            onPress={() => select(id)} style={[ui.option, styles.filter, filter === id && ui.selected]}>
            <Text style={ui.linkText}>{name}</Text>
          </Pressable>
        ))}
      </View>
      <Text style={ui.label}>Shared this month</Text>
      {monthly && <Text style={ui.title}>{formatMoney(total ?? 0)}</Text>}
      {!!total && shown < total && <Text style={ui.subtitle}>
        {formatMoney(total - shown)} included without purchase details
      </Text>}
      {!!rows.length && <Text style={ui.label}>Shared purchases</Text>}
    </>}
    ListEmptyComponent={monthly ? <Text style={ui.note}>No purchase details shared this month</Text> : <ActivityIndicator />}
    renderItem={({ item }) => <View style={[ui.panel, styles.purchase]}>
      <View style={ui.grow}>
        <Text style={styles.title}>{item.title || item.name}</Text>
        <Text style={ui.subtitle}>{people.get(item.member_id)} · {item.date}{item.title ? ' · ' + item.name : ''}</Text>
      </View>
      <Text style={styles.title}>{formatMoney(item.amount_minor)}</Text>
    </View>} />;
}

const styles = StyleSheet.create({
  filter: { paddingHorizontal: 14, maxWidth: '100%' },
  purchase: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 10 },
  title: { fontWeight: '700', fontSize: 15, color: colors.ink },
});
