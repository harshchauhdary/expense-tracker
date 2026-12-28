import { useState } from 'react';
import { Pressable, Text, TextInput } from 'react-native';
import { supabase } from '../cloud/supabase';
import { Action, ErrorNotice, Sheet, ui } from '../components/Controls';
import { PasswordInput } from '../components/PasswordInput';
import { useAuth } from '../context/AuthContext';
import { useExpenses } from '../context/ExpenseContext';

interface SheetProps { onClose: () => void }

export function ProfileSheet({ name, onSave, onClose }: SheetProps & { name: string; onSave: (name: string) => void }) {
  const { user } = useAuth();
  const [draft, setDraft] = useState(name);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async () => {
    if (!supabase || !user || busy) return;
    const displayName = draft.trim();
    if (!displayName) return setError('Enter your name.');
    setBusy(true);
    setError(null);
    try {
      const { error } = await supabase.from('profiles').update({ display_name: displayName })
        .eq('id', user.id).select('id').single();
      if (error) throw error;
      onSave(displayName);
    } catch {
      setError('Could not save your name. Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet title="Edit profile" onClose={onClose} busy={busy}>
      <Text style={ui.label}>Display name</Text>
      <TextInput accessibilityLabel="Display name" autoCapitalize="words" autoComplete="name" autoCorrect={false}
        editable={!busy} maxLength={80} style={ui.input} value={draft} onChangeText={setDraft} onSubmitEditing={save} />
      <Text style={ui.label}>Email</Text>
      <Text selectable style={ui.subtitle}>{user?.email}</Text>
      <ErrorNotice message={error} />
      <Action label={busy ? 'Saving…' : 'Save changes'} disabled={busy || draft.trim() === name} onPress={save} />
    </Sheet>
  );
}

export function PasswordSheet({ onClose, onSaved }: SheetProps & { onSaved: () => void }) {
  const { changePassword } = useAuth();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    if (busy) return;
    if (!current) return setError('Enter your current password.');
    if (next.length < 8) return setError('Use at least 8 characters for your new password.');
    if (current === next) return setError('Choose a different password.');
    if (confirmation !== next) return setError('The new passwords don’t match.');
    setBusy(true);
    setError(null);
    try {
      const result = await changePassword(current, next);
      if (result.error) return setError(result.error);
      onSaved();
    } catch {
      setError('Could not change your password. Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet title="Change password" busy={busy} onClose={onClose}>
      <PasswordInput label="Current password" busy={busy} value={current} onChangeText={setCurrent} />
      <PasswordInput label="New password" busy={busy} newPassword placeholder="At least 8 characters"
        value={next} onChangeText={setNext} />
      <PasswordInput label="Confirm new password" busy={busy} newPassword
        value={confirmation} onChangeText={setConfirmation} onSubmit={submit} />
      <ErrorNotice message={error} />
      <Action label={busy ? 'Updating…' : 'Update password'} disabled={busy} onPress={submit} />
    </Sheet>
  );
}

export function GuestImportSheet({ onClose }: SheetProps) {
  const { user } = useAuth();
  const { importGuestData } = useExpenses();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const moveRecords = async () => {
    if (!user || busy) return;
    setBusy(true);
    setError(null);
    try {
      await importGuestData();
      onClose();
    } catch {
      setError('Could not import guest records. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet title="Import guest expenses?" busy={busy} onClose={onClose}>
      <Text style={ui.subtitle}>Permanently move all guest records on this device to {user?.email || 'your account'}? They’ll no longer appear when signed out.</Text>
      <ErrorNotice message={error} />
      <Action label={busy ? 'Importing…' : 'Import guest expenses'} disabled={busy} onPress={moveRecords} />
      <Pressable accessibilityRole="button" disabled={busy} style={ui.link} onPress={onClose}>
        <Text style={ui.linkText}>Not now</Text>
      </Pressable>
    </Sheet>
  );
}
