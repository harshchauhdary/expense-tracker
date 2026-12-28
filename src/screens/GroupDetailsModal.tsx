import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Platform, Pressable, Share, StyleSheet, Switch, Text, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { Share2 } from 'lucide-react-native';
import {
  createGroupInvite, getGroupInvite, reviewGroupJoinRequest, revokeGroupInvite, setGroupInviteApproval, type InviteState,
} from '../cloud/groupInvites';
import { Action, ErrorNotice, Sheet, ui } from '../components/Controls';
import { ExpenseRow } from '../components/ExpenseRow';
import { useAuth } from '../context/AuthContext';
import { useExpenses } from '../context/ExpenseContext';
import { useSync } from '../context/SyncContext';
import { formatInviteCode, inviteUrl } from '../domain/invites';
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
        <Invitations key={current.id} group={current} onOpenAuth={onOpenAuth} />
      )}
      <Text style={ui.label}>Recent expenses</Text>
      {!recent.length && <Text style={ui.subtitle}>Choose this group when adding an expense to see it here.</Text>}
      {recent.map((expense) => (
        <ExpenseRow key={expense.id} expense={expense} category={categories.find((item) => item.id === expense.categoryId)} />
      ))}
    </Sheet>
  );
}

function Invitations({ group, onOpenAuth }: { group: ExpenseGroup; onOpenAuth: () => void }) {
  const { user, configured } = useAuth();
  if (!configured) return <Text style={ui.note}>This group is local. Invitations require cloud sync.</Text>;
  if (!user) return (
    <>
      <Text style={ui.note}>This is a guest group. Sign in and import your guest data before inviting people.</Text>
      <Action label="Sign in to invite others" onPress={onOpenAuth} />
    </>
  );
  return <InviteManager group={group} />;
}

function InviteManager({ group }: { group: ExpenseGroup }) {
  const { syncNow } = useSync();
  const { id, role, syncStatus } = group;
  const owner = role === 'owner';
  const [invite, setInvite] = useState<InviteState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<'replace' | 'revoke' | null>(null);
  const revision = useRef(0);
  const writing = useRef(false);

  const refresh = useCallback(async () => {
    if (writing.current) return;
    const request = ++revision.current;
    try {
      if (syncStatus === 'pending' && !await syncNow()) throw new Error('Group not synced');
      if (request !== revision.current) return;
      const next = await getGroupInvite(id);
      if (request !== revision.current) return;
      setInvite(next);
      setError(null);
    } catch {
      if (request !== revision.current) return;
      setInvite(null);
      setError('Could not load invitations. Check your connection and sync this group.');
    }
  }, [id, syncNow, syncStatus]);

  useEffect(() => {
    void refresh();
    const timer = setInterval(() => {
      if (AppState.currentState === 'active') void refresh();
    }, 20000);
    const listener = AppState.addEventListener('change', state => {
      if (state === 'active') void refresh();
    });
    return () => {
      revision.current++;
      clearInterval(timer);
      listener.remove();
    };
  }, [refresh]);

  useEffect(() => { setConfirm(null); }, [invite?.token]);

  const update = async (operation: () => Promise<InviteState>) => {
    if (writing.current) return;
    writing.current = true;
    revision.current++;
    setBusy(true);
    setConfirm(null);
    setError(null);
    try {
      setInvite(await operation());
    } catch {
      setInvite(null);
      setError('Could not confirm the change. Refresh to check the current invitation.');
    } finally {
      writing.current = false;
      setBusy(false);
    }
  };

  if (!invite) return (
    <View>
      <ErrorNotice message={error} />
      {error ? <Action label="Refresh invitation" onPress={refresh} /> : <Text style={ui.subtitle}>Loading invitation…</Text>}
    </View>
  );

  const active = !!invite.token && !!invite.expires_at && Date.parse(invite.expires_at) > Date.now();
  const rotating = confirm === 'replace';

  return (
    <View>
      <Text style={ui.label}>Group invitation</Text>
      <View style={ui.panel}>
        <View style={styles.row}>
          <View style={ui.grow}>
            <Text style={styles.name}>{owner ? 'Require owner approval' : 'Joining this group'}</Text>
            <Text style={ui.subtitle}>{invite.requires_approval ? 'The owner reviews each request.' : 'Anyone with the link or code can join.'}</Text>
          </View>
          {owner && <Switch accessibilityLabel="Require owner approval" disabled={busy || !!confirm}
            value={invite.requires_approval} trackColor={{ true: colors.primary }}
            onValueChange={required => update(() => setGroupInviteApproval(id, required))} />}
        </View>
        {active && invite.token && invite.expires_at ? (
          confirm ? (
            <>
              <Text style={ui.note}>The current link and code will stop working. Pending requests will be canceled. Existing members will stay.</Text>
              <Action label={rotating ? 'Replace invitation' : 'Revoke invitation'} tone="danger"
                onPress={() => update(() => rotating ? createGroupInvite(id) : revokeGroupInvite(id))} />
              <Link label="Cancel" onPress={() => setConfirm(null)} />
            </>
          ) : (
            <>
              <ShareInvite key={invite.token} token={invite.token} expiresAt={invite.expires_at} busy={busy} />
              <View style={styles.row}>
                <Link label="Replace" disabled={busy} onPress={() => setConfirm('replace')} />
                <Link label="Revoke" danger disabled={busy} onPress={() => setConfirm('revoke')} />
              </View>
            </>
          )
        ) : (
          <Action label={busy ? 'Saving…' : 'Create 7-day invite'} disabled={busy} onPress={() => update(() => createGroupInvite(id))} />
        )}
      </View>
      {owner && active && (invite.requires_approval || !!invite.requests.length) && (
        <>
          <Text style={ui.label}>Join requests · {invite.requests.length}</Text>
          {invite.requests.length === 0 && <Text style={ui.subtitle}>No requests yet.</Text>}
          {invite.requests.map(request => (
            <View key={request.request_id} style={[ui.panel, styles.request]}>
              <Text style={styles.name}>{request.display_name}</Text>
              <Text style={ui.subtitle}>Ref {request.requester_ref} · {new Date(request.requested_at).toLocaleDateString()}</Text>
              <View style={styles.row}>
                <Link label="Deny" danger disabled={busy || !!confirm}
                  onPress={() => update(() => reviewGroupJoinRequest(id, request.request_id, false))} />
                <Link label="Approve" disabled={busy || !!confirm} onPress={() => update(async () => {
                  const next = await reviewGroupJoinRequest(id, request.request_id, true);
                  void syncNow();
                  return next;
                })} />
              </View>
            </View>
          ))}
        </>
      )}
    </View>
  );
}

function ShareInvite({ token, expiresAt, busy }: { token: string; expiresAt: string; busy: boolean }) {
  const [copied, setCopied] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const code = formatInviteCode(token);
  const url = inviteUrl(token);

  const copy = async (value: string, label: string) => {
    setError(null);
    try {
      if (!await Clipboard.setStringAsync(value)) throw new Error('Copy failed');
      setCopied(label);
    } catch {
      setError('Could not copy. Select the text to copy it manually.');
    }
  };
  const share = async () => {
    setError(null);
    try {
      await Share.share({ message: 'Join my group in Tallo. Open this link or enter the code in Groups.\n' + url + '\nCode: ' + code });
    } catch {
      setError('Could not open sharing. Copy the code or link instead.');
    }
  };

  return (
    <>
      <Text selectable numberOfLines={1} adjustsFontSizeToFit style={styles.code}>{code}</Text>
      <Text selectable style={styles.url}>{url}</Text>
      <Text style={ui.subtitle}>Reusable until {new Date(expiresAt).toLocaleString()}</Text>
      <View style={styles.row}>
        <Link label={copied === 'code' ? 'Code copied' : 'Copy code'} disabled={busy} onPress={() => copy(code, 'code')} />
        <Link label={copied === 'link' ? 'Link copied' : 'Copy link'} disabled={busy} onPress={() => copy(url, 'link')} />
      </View>
      {Platform.OS !== 'web' && <Action label="Share invite" icon={<Share2 color={colors.surface} size={18} />}
        disabled={busy} onPress={share} />}
      <ErrorNotice message={error} />
    </>
  );
}

function Link({ label, danger, disabled, onPress }: {
  label: string; danger?: boolean; disabled?: boolean; onPress: () => void;
}) {
  return (
    <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress}
      style={({ pressed }) => [ui.link, styles.link, (disabled || pressed) && ui.pressed]}>
      <Text style={[ui.linkText, danger && { color: colors.danger }]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: 10, alignItems: 'center' },
  link: { flexGrow: 1, flexBasis: 0 },
  name: { color: colors.ink, fontSize: 16, fontWeight: '700' },
  request: { marginBottom: 8, paddingBottom: 4 },
  code: { color: colors.primaryDark, backgroundColor: colors.primarySoft, borderRadius: 10, padding: 12,
    marginTop: 14, fontSize: 17, fontWeight: '800', textAlign: 'center', letterSpacing: 0.6 },
  url: { color: colors.primary, marginTop: 10, fontSize: 14 },
});
