import { useState } from 'react';
import { Text, TextInput } from 'react-native';
import { Action, ColorOptions, defaultColor, ErrorNotice, type ModalProps, Sheet, ui } from '../components/Controls';
import { useExpenses } from '../context/ExpenseContext';
import { colors } from '../theme';

export function CreateGroupModal({ visible, onClose }: ModalProps) {
  return visible ? <GroupForm onClose={onClose} /> : null;
}

function GroupForm({ onClose }: { onClose: () => void }) {
  const { addGroup, groups } = useExpenses();
  const [name, setName] = useState('');
  const [color, setColor] = useState(defaultColor);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const save = async () => {
    if (saving) return;
    if (!name.trim()) return setError('Give your group a name.');
    if (groups.some((item) => item.name.toLowerCase() === name.trim().toLowerCase())) {
      return setError('Choose a different name so you can tell your groups apart.');
    }
    setSaving(true);
    try {
      await addGroup({ name: name.trim(), color });
      onClose();
    } catch {
      setError('Could not create this group. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Sheet title="Create a group" onClose={onClose} busy={saving}>
      <Text style={ui.subtitle}>Keep a ledger for family, roommates or a trip. You can invite others after connecting cloud sync.</Text>
      <Text style={ui.label}>Group name</Text>
      <TextInput autoFocus accessibilityLabel="Group name" maxLength={60} onChangeText={setName}
        placeholder="e.g. Summer trip" placeholderTextColor={colors.inkMuted} style={ui.input} value={name} />
      <ColorOptions value={color} onChange={setColor} />
      <ErrorNotice message={error} />
      <Action disabled={saving} onPress={save} label={saving ? 'Saving…' : 'Create group'} />
    </Sheet>
  );
}
