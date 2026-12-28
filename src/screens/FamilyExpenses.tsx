import { ChevronLeft, ChevronRight } from 'lucide-react-native';
import { fromDateKey } from '../domain/date';
import { useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { ScreenHeader, ui } from '../components/Controls';
import { ScopeSwitch } from '../components/FamilyControls';
import { useFamily } from '../context/FamilyContext';
import { usePullToRefresh } from '../context/SyncContext';
import { monthWindow, summarizeFamily } from '../domain/familyReport';
import { formatMoney } from '../domain/money';
import { colors } from '../theme';

export function FamilyExpenses({ onAddExpense }: { onAddExpense: () => void }) {
  const { family, report, historyMonth, browseMonth } = useFamily();
  const refreshControl = usePullToRefresh();
  const [member, select] = useState('');
  const people = new Map(family?.family?.members.map(m => [m.id, m.self ? 'You' : m.name]));
  const filter = people.has(member) ? member : '';
  const date = historyMonth ?? report?.today;
  const month = date ? monthWindow(date) : null;
  const monthly = report && month && summarizeFamily(report, historyMonth ? month.end_date : report.today);
  const canGoBack = !!(month && report?.first_date && month.start_date > report.first_date);
  const move = (offset: number) => {
    if (!date || !report) return;
    const next = monthWindow(date, offset);
    browseMonth(next.end_date >= report.today ? null : next.start_date);
  };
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
      <View style={styles.month}>
        <Pressable accessibilityRole="button" accessibilityLabel="Previous month"
          disabled={!canGoBack} style={ui.iconButton} onPress={() => move(-1)}>
          <ChevronLeft color={canGoBack ? colors.primary : colors.border} />
        </Pressable>
        <Text style={ui.heading}>{date && fromDateKey(date).toLocaleDateString('en-CA', { month: 'long', year: 'numeric' })}</Text>
        <Pressable accessibilityRole="button" accessibilityLabel="Next month"
          disabled={!historyMonth || !report} style={ui.iconButton} onPress={() => move(1)}>
          <ChevronRight color={historyMonth && report ? colors.primary : colors.border} />
        </Pressable>
      </View>
      {monthly && <Text style={ui.title}>{formatMoney(total ?? 0)}</Text>}
      {!!total && shown < total && <Text style={ui.subtitle}>
        {formatMoney(total - shown)} included without purchase details
      </Text>}
      {!!rows.length && <Text style={ui.label}>Shared purchases</Text>}
    </>}
    ListEmptyComponent={monthly ? <Text style={ui.note}>No purchase details shared for this month</Text> : <ActivityIndicator />}
    renderItem={({ item }) => <View style={[ui.panel, styles.purchase]}>
      <View style={ui.grow}>
        <Text style={styles.title}>{item.title || item.name}</Text>
        <Text style={ui.subtitle}>{people.get(item.member_id)} · {item.date}{item.title ? ' · ' + item.name : ''}</Text>
      </View>
      <Text style={styles.title}>{formatMoney(item.amount_minor)}</Text>
    </View>} />;
}

const styles = StyleSheet.create({
  month: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginVertical: 12 },
  filter: { paddingHorizontal: 14, maxWidth: '100%' },
  purchase: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 10 },
  title: { fontWeight: '700', fontSize: 15, color: colors.ink },
});
