import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Pencil, Plus } from 'lucide-react-native';
import { CategoryBadge } from '../components/CategoryBadge';
import { Action, type ModalProps, Sheet, ui } from '../components/Controls';
import { useExpenses } from '../context/ExpenseContext';
import { colors } from '../theme';
import { CategoryForm } from './CreateCategoryModal';

export function CategoriesModal({ visible, onClose }: ModalProps) {
  return visible ? <CategoryList onClose={onClose} /> : null;
}

function CategoryList({ onClose }: Pick<ModalProps, 'onClose'>) {
  const { categories, expenses } = useExpenses();
  const [editor, setEditor] = useState<{ id?: string } | null>(null);
  const available = categories.filter(item => !item.archived && !item.readOnly);
  const custom = available.filter(item => !item.isDefault);
  if (editor) {
    const category = custom.find(item => item.id === editor.id);
    if (!editor.id || category) return <CategoryForm category={category} onClose={() => setEditor(null)} />;
  }

  const usage = new Map<string, number>();
  for (const item of expenses) usage.set(item.categoryId, (usage.get(item.categoryId) ?? 0) + 1);

  return (
    <Sheet title="Categories" onClose={onClose}>
      <Action label="New category" icon={<Plus color={colors.accent} size={20} />} onPress={() => setEditor({})} />
      <Text accessibilityRole="header" style={ui.label}>Your categories</Text>
      {!custom.length && <Text style={ui.subtitle}>Create a category for spending like coffee, pets or travel.</Text>}
      {!!custom.length && (
        <View style={[ui.panel, styles.list]}>
          {custom.map((category, index) => {
            const count = usage.get(category.id) ?? 0;
            return (
              <Pressable key={category.id} accessibilityRole="button" accessibilityLabel={'Edit ' + category.name}
                onPress={() => setEditor({ id: category.id })}
                style={({ pressed }) => [styles.row, !!index && styles.divider, pressed && ui.pressed]}>
                <CategoryBadge category={category} compact />
                <View style={ui.grow}>
                  <Text style={styles.name}>{category.name}</Text>
                  <Text style={styles.count}>{count} expense{count === 1 ? '' : 's'}</Text>
                </View>
                <Pencil color={colors.primary} size={18} />
              </Pressable>
            );
          })}
        </View>
      )}
      <Text accessibilityRole="header" style={ui.label}>Built-in categories</Text>
      <View style={ui.options}>
        {available.filter(item => item.isDefault).map(item => <CategoryBadge key={item.id} category={item} />)}
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  list: { paddingVertical: 0 },
  row: { flexDirection: 'row', gap: 12, paddingVertical: 12, alignItems: 'center' },
  divider: { borderTopWidth: 1, borderColor: colors.border },
  name: { color: colors.ink, fontSize: 16, fontWeight: '700' },
  count: { color: colors.inkMuted, marginTop: 3, fontSize: 13 },
});
