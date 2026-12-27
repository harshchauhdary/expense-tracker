import { useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import { Action, ColorOptions, defaultColor, ErrorNotice, type ModalProps, Sheet, ui } from '../components/Controls';
import { useExpenses } from '../context/ExpenseContext';
import { colors } from '../theme';

const icons = ['☕', '🐾', '🎁', '✈️', '🏠', '📚', '💪', '✨'];

export function CreateCategoryModal({ visible, onClose }: ModalProps) {
  return visible ? <CategoryForm onClose={onClose} /> : null;
}

function CategoryForm({ onClose }: { onClose: () => void }) {
  const { addCategory, categories } = useExpenses();
  const [name, setName] = useState('');
  const [icon, setIcon] = useState(icons[0]);
  const [color, setColor] = useState(defaultColor);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const save = async () => {
    if (saving) return;
    if (!name.trim()) return setError('Give this category a name.');
    if (categories.some((item) => !item.readOnly && item.name.toLowerCase() === name.trim().toLowerCase())) {
      return setError('You already have a category with this name.');
    }
    setSaving(true);
    try {
      await addCategory({ name: name.trim(), icon, color });
      onClose();
    } catch {
      setError('Could not create this category. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Sheet title="New category" onClose={onClose} busy={saving}>
      <Text style={ui.label}>Category name</Text>
      <TextInput autoFocus accessibilityLabel="Category name" maxLength={40} onChangeText={setName}
        placeholder="e.g. Coffee" placeholderTextColor={colors.inkMuted} style={ui.input} value={name} />
      <Text style={ui.label}>Icon</Text>
      <View style={ui.options}>
        {icons.map((item) => (
          <Pressable key={item} accessibilityRole="radio" accessibilityState={{ checked: icon === item }}
            onPress={() => setIcon(item)} style={[ui.option, icon === item && ui.selected]}>
            <Text style={{ fontSize: 20 }}>{item}</Text>
          </Pressable>
        ))}
      </View>
      <ColorOptions value={color} onChange={setColor} />
      <ErrorNotice message={error} />
      <Action disabled={saving} onPress={save} label={saving ? 'Saving…' : 'Create category'} />
    </Sheet>
  );
}
