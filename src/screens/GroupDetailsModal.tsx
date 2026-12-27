import { useState } from 'react';
import { Platform, Share, Text, TextInput, View } from 'react-native';
import { createGroupInvite, type CreatedInvite } from '../cloud/groupInvites';
import { Action, ErrorNotice, Sheet, ui } from '../components/Controls';
import { ExpenseRow } from '../components/ExpenseRow';
import { useAuth } from '../context/AuthContext';
import { useExpenses } from '../context/ExpenseContext';
import { useSync } from '../context/SyncContext';
import type { ExpenseGroup } from '../domain/models';
import { colors } from '../theme';

interface GroupDetailsModalProps { group: ExpenseGroup | null; onClose: () => void; onOpenAuth: () => void }

export function GroupDetailsModal({ group, onClose, onOpenAuth }: GroupDetailsModalProps) {
  const { groups, expenses, categories } = useExpenses();
  if (!group) return null;
  const current = groups.find((item) => item.id === group.id);
  if (!current) {
    return <Sheet title="Group" onClose={onClose}><Text style={ui.subtitle}>This ledger is no longer available.</Text></Sheet>;
  }
  const recent = expenses.filter((item) => item.groupId === current.id).slice(0, 5);
  return (
    <Sheet title="Group" onClose={onClose}>
      <Text style={ui.title}>{current.name}</Text>
      <Text style={ui.subtitle}>
        {current.memberCount} member{current.memberCount === 1 ? '' : 's'} · {current.role === 'admin' ? 'Admin' : current.readOnly ? 'Member' : 'Owner'}
      </Text>
      {current.readOnly ? <Text style={ui.note}>Only owners and admins can invite others.</Text> : (
        <Invitations key={current.id} groupId={current.id} onOpenAuth={onOpenAuth} />
      )}
      <Text style={ui.label}>Recent expenses</Text>
      {!recent.length && <Text style={ui.subtitle}>Choose this group when adding an expense to see it here.</Text>}
      {recent.map((expense) => (
        <ExpenseRow key={expense.id} expense={expense} category={categories.find((item) => item.id === expense.categoryId)} />
      ))}
    </Sheet>
  );
}

function Invitations({ groupId, onOpenAuth }: { groupId: string; onOpenAuth: () => void }) {
  const { user, configured } = useAuth();
  const { syncNow } = useSync();
  const [email, setEmail] = useState('');
  const [invite, setInvite] = useState<(CreatedInvite & { recipient: string }) | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  const createInvite = async () => {
    if (!user || creating) return;
    const recipient = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient)) return setError('Enter a valid email address.');
    if (recipient === user.email?.toLowerCase()) return setError('You are already in this group.');
    setCreating(true);
    setError(null);
    try {
      if (!(await syncNow())) return setError('Sync this group before creating an invite. Check your connection and retry.');
      const result = await createGroupInvite(groupId, recipient);
      setInvite({ ...result, recipient });
    } catch {
      setError('Could not create an invite. Check your account and connection, then try again.');
    } finally {
      setCreating(false);
    }
  };

  const shareInvite = async () => {
    if (!invite) return;
    try {
      setError(null);
      await Share.share({ message: 'Join my expense group: ' + invite.shareUrl });
    } catch {
      setError('Could not open sharing. Please try again.');
    }
  };

  if (!configured) return <Text style={ui.note}>This ledger is local. Invitations require a build with cloud sync enabled.</Text>;
  if (!user) return <Action label="Sign in to invite others" onPress={onOpenAuth} />;

  return (
    <View>
      <Text style={ui.label}>Invite someone</Text>
      <TextInput accessibilityLabel="Invite email" autoCapitalize="none" autoCorrect={false} keyboardType="email-address"
        editable={!creating} maxLength={254} onChangeText={(value) => { setEmail(value); setInvite(null); setError(null); }}
        placeholder="friend@example.com" placeholderTextColor={colors.inkMuted} style={ui.input} value={email} />
      <ErrorNotice message={error} />
      {invite ? (
        <>
          <Text style={ui.note}>Only the verified account for {invite.recipient} can join. Share this link privately before {new Date(invite.expiresAt).toLocaleString()}.</Text>
          {Platform.OS === 'web' ? <Text selectable style={ui.subtitle}>{invite.shareUrl}</Text>
            : <Action label="Share private invite" onPress={shareInvite} />}
        </>
      ) : (
        <Action label={creating ? 'Creating…' : 'Create private invite'} disabled={creating} onPress={createInvite} />
      )}
    </View>
  );
}
