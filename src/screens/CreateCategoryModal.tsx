import { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Trash2 } from 'lucide-react-native';
import { Action, ColorOptions, defaultColor, ErrorNotice, type ModalProps, Sheet, ui } from '../components/Controls';
import { useExpenses } from '../context/ExpenseContext';
import type { Category } from '../domain/models';
import { colors } from '../theme';

const icons = ['☕', '🐾', '🎁', '✈️', '🏠', '📚', '💪', '✨', '🌱', '🎨', '🚲', '💻'];

export function CreateCategoryModal({ visible, onClose }: ModalProps) {
  return visible ? <CategoryForm onClose={onClose} /> : null;
}

export function CategoryForm({ onClose, category }: { onClose: () => void; category?: Category }) {
  const { addCategory, updateCategory, categories } = useExpenses();
  const [name, setName] = useState(category?.name ?? '');
  const [icon, setIcon] = useState(category?.icon ?? icons[0]);
  const [color, setColor] = useState(category?.color ?? defaultColor);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [removing, setRemoving] = useState(false);

  if (removing && category) {
    return <RemoveCategory category={category} onCancel={() => setRemoving(false)} onClose={onClose} />;
  }

  const save = async () => {
    if (saving) return;
    if (!name.trim()) return setError('Give this category a name.');
    if (categories.some(item => !item.readOnly && !item.archived && item.id !== category?.id
      && item.name.toLowerCase() === name.trim().toLowerCase())) {
      return setError('You already have a category with this name.');
    }
    setSaving(true);
    try {
      const input = { name: name.trim(), icon, color };
      if (category) await updateCategory(category.id, input);
      else await addCategory(input);
      onClose();
    } catch {
      setError('Could not save this category. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Sheet title={category ? 'Edit category' : 'New category'} onClose={onClose} busy={saving}>
      <Text style={ui.label}>Category name</Text>
      <View style={styles.row}>
        <View style={[ui.option, { backgroundColor: color + '20' }]}><Text style={styles.emoji}>{icon}</Text></View>
        <TextInput autoFocus={!category} accessibilityLabel="Category name" maxLength={40} onChangeText={setName}
          placeholder="e.g. Coffee" placeholderTextColor={colors.inkMuted} style={[ui.input, ui.grow]} value={name} />
      </View>
      <Text style={ui.label}>Icon</Text>
      <View style={ui.options}>
        {icons.map((item) => (
          <Pressable key={item} accessibilityRole="radio" accessibilityState={{ checked: icon === item }}
            onPress={() => setIcon(item)} style={[ui.option, icon === item && ui.selected]}>
            <Text style={styles.emoji}>{item}</Text>
          </Pressable>
        ))}
      </View>
      <ColorOptions value={color} onChange={setColor} />
      <ErrorNotice message={error} />
      <Action disabled={saving} onPress={save} label={saving ? 'Saving…' : category ? 'Save changes' : 'Create category'} />
      {category && (
        <Pressable accessibilityRole="button" accessibilityLabel="Remove category" disabled={saving}
          onPress={() => setRemoving(true)} style={[ui.link, styles.remove]}>
          <Trash2 size={16} color={colors.danger} />
          <Text style={[ui.linkText, { color: colors.danger }]}>Remove category</Text>
        </Pressable>
      )}
    </Sheet>
  );
}

function RemoveCategory({ category, onCancel, onClose }: {
  category: Category; onCancel: () => void; onClose: () => void;
}) {
  const { archiveCategory, categories, recurringSchedules } = useExpenses();
  const [replacement, setReplacement] = useState<string>();
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const count = recurringSchedules.filter(item => !item.readOnly && item.categoryId === category.id).length;
  const choices = categories.filter(item => !item.archived && !item.readOnly && item.id !== category.id);
  const needsChoice = count > 0 && !choices.some(item => item.id === replacement);

  const remove = async () => {
    if (saving || needsChoice) return;
    setSaving(true);
    try {
      await archiveCategory(category.id, replacement);
      onClose();
    } catch {
      setError('Could not remove this category. Check your recurring expenses and try again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Sheet title="Remove category?" busy={saving} onClose={onCancel}>
      <Text style={ui.heading}>{category.icon} {category.name}</Text>
      <Text style={ui.subtitle}>Past expenses and insights will keep this label. It won’t appear when adding expenses.</Text>
      {count > 0 && (
        <>
          <Text style={ui.label}>Move {count} recurring expense{count === 1 ? '' : 's'} to</Text>
          <Text style={styles.caption}>This includes paused schedules.</Text>
          <View style={ui.options}>
            {choices.map(item => (
              <Pressable key={item.id} accessibilityRole="radio" accessibilityLabel={item.name}
                accessibilityState={{ checked: replacement === item.id }} onPress={() => setReplacement(item.id)}
                style={[ui.option, styles.choice, replacement === item.id && ui.selected]}>
                <Text style={styles.name}>{item.icon}  {item.name}</Text>
              </Pressable>
            ))}
          </View>
        </>
      )}
      <ErrorNotice message={error} />
      <Action disabled={saving || needsChoice} tone="danger" onPress={remove}
        label={saving ? 'Removing…' : 'Remove category'} />
      <Pressable accessibilityRole="button" disabled={saving} onPress={onCancel} style={ui.link}>
        <Text style={ui.linkText}>Cancel</Text>
      </Pressable>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  remove: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 8 },
  emoji: { fontSize: 20 },
  choice: { paddingHorizontal: 12, maxWidth: '100%' },
  name: { color: colors.ink, fontWeight: '600', fontSize: 14 },
  caption: { color: colors.inkMuted, marginBottom: 12 },
});
