import { useEffect, useState } from 'react';
import { Platform, Pressable, Share, StyleSheet, Text, TextInput, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { ChevronRight, Share2, ShieldCheck, Users } from 'lucide-react-native';
import { type Family, type FamilyAction, type FamilyMember, updateFamily } from '../cloud/family';
import { Action, ErrorNotice, type ModalProps, Sheet, ui } from '../components/Controls';
import { useAuth } from '../context/AuthContext';
import { useFamily } from '../context/FamilyContext';
import { errorMessage } from '../domain/errors';
import { formatInviteCode, inviteUrl } from '../domain/invites';
import { colors, radii } from '../theme';
import { SharingForm, StartFamily, visibilityLabel } from './FamilySharing';

interface Props extends ModalProps {
  invite: string | null;
  clearInvite: () => void;
  onOpenAuth: () => void;
}

export function FamilyModal(props: Props) {
  return props.visible ? <FamilySheet {...props} /> : null;
}

function FamilySheet({ onClose, onOpenAuth, invite, clearInvite }: Props) {
  const { user, configured } = useAuth();
  const { family: state, loading, error, clearFamily, refreshFamily } = useFamily();
  const [busy, setBusy] = useState(false);
  const [issue, setIssue] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [showCode, setShowCode] = useState(false);
  const family = state?.family;
  const pending = state?.pending;

  useEffect(() => { void refreshFamily(); }, [refreshFamily]);

  async function save(change: FamilyAction, success?: string) {
    if (busy) return;
    setBusy(true);
    setIssue(null);
    setNotice(null);
    try {
      await updateFamily(change, family?.id);
      setShowCode(change.action === 'rotate');
      clearFamily();
      clearInvite();
      if (success) setNotice(success);
    } catch (e) {
      setIssue(errorMessage(e, 'Could not save. Check your connection and try again.'));
    } finally {
      await refreshFamily();
      setBusy(false);
    }
  }

  let content;
  if (!user) {
    content = (
      <>
        <Text style={ui.title}>{invite ? 'Family invitation' : 'Share with family'}</Text>
        <Text style={ui.subtitle}>Choose what to share. Keep private purchases out of family totals and disconnect anytime.</Text>
        {configured ? <Action label={invite ? 'Sign in to join' : 'Sign in to get started'} onPress={onOpenAuth} />
          : <Text style={ui.note}>Family requires cloud sync.</Text>}
      </>
    );
  } else if (!state) {
    content = busy || loading ? <Text style={ui.subtitle}>{busy ? 'Updating family…' : 'Checking membership…'}</Text> : (
      <>
        <ErrorNotice message={error || 'Family is unavailable. Check your connection.'} />
        <Action label="Retry" onPress={refreshFamily} />
      </>
    );
  } else if (family) {
    content = (
      <>
        {invite && <Text style={ui.note}>You’re already in a family. You can only belong to one at a time.</Text>}
        <ManageFamily key={family.members.find(member => member.self)?.id} family={family}
          share={state.share_by_default} showCode={showCode}
          save={save} busy={busy} error={issue} resetError={() => setIssue(null)} />
      </>
    );
  } else if (pending) {
    content = (
      <>
        <Text style={ui.title}>{pending.name}</Text>
        <Text style={ui.note}>Waiting for owner approval. No spending is shared yet.</Text>
        <Text selectable style={ui.label}>Request reference · {reference(pending.id)}</Text>
        <Text style={ui.subtitle}>Tell the owner this reference to verify it’s you. Approval starts sharing at your chosen level. Cancel to change settings or request another family.</Text>
        <ErrorNotice message={issue} />
        <Action label="Check status" disabled={busy || loading} onPress={refreshFamily} />
        <Link label="Cancel request" danger disabled={busy} onPress={() => save({ action: 'cancel' }, 'Request canceled.')} />
      </>
    );
  } else {
    content = <StartFamily key={invite} invite={invite} busy={busy} error={issue} onSubmit={value =>
      save('token' in value ? { action: 'request', ...value } : { action: 'create', ...value })} />;
  }
  return (
    <Sheet title="Family" busy={busy} onClose={onClose}>
      {notice && <Text style={ui.note} accessibilityLiveRegion="polite">{notice}</Text>}
      {content}
    </Sheet>
  );
}

type Save = (change: FamilyAction, success?: string) => Promise<void>;
type Confirmation = { label: string; description: string; change: FamilyAction; danger?: boolean; success?: string };

function ManageFamily({ family, share, showCode, save, busy, error, resetError }: {
  family: Family; share: boolean; showCode: boolean; save: Save; busy: boolean; error: string | null; resetError: () => void;
}) {
  const me = family.members.find(member => member.self)!;
  const owner = me.id === family.owner_id;
  const [page, setPage] = useState<'overview' | 'sharing' | 'invite' | 'rename'>(showCode && owner ? 'invite' : 'overview');
  const [confirm, setConfirm] = useState<Confirmation | null>(null);
  const [name, setName] = useState(family.name);

  const back = () => {
    resetError();
    if (confirm) setConfirm(null);
    else setPage('overview');
  };

  if (confirm) return (
    <>
      <Text style={ui.heading}>{confirm.label}?</Text>
      <Text style={ui.subtitle}>{confirm.description}</Text>
      <ErrorNotice message={error} />
      <Action label={busy ? 'Saving…' : confirm.label} tone={confirm.danger ? 'danger' : 'primary'}
        disabled={busy} onPress={() => save(confirm.change, confirm.success)} />
      <Link label="Cancel" disabled={busy} onPress={back} />
    </>
  );

  if (page !== 'overview') return (
    <>
      {page === 'sharing' && (
        <>
          {me.paused && <Text style={ui.note}>Sharing stays paused until you resume.</Text>}
          <SharingForm key={[me.visibility, me.paused, share].join(':')}
            initial={{ visibility: me.visibility, share_by_default: share }} label="Save sharing settings"
            busy={busy} error={error} onSave={settings => save({ action: 'preferences', paused: me.paused, ...settings })} />
        </>
      )}
      {page === 'invite' && owner && <Invitations key={family.invite?.token} invite={family.invite} save={save}
        confirm={setConfirm} busy={busy} error={error} />}
      {page === 'rename' && owner && (
        <>
          <Text style={ui.label}>Family name</Text>
          <TextInput style={ui.input} accessibilityLabel="Family name" maxLength={60} value={name}
            editable={!busy} onChangeText={setName} />
          <ErrorNotice message={error} />
          <Action label="Rename family" disabled={busy || !name.trim() || name.trim() === family.name}
            onPress={() => save({ action: 'rename', name: name.trim() })} />
        </>
      )}
      <Link label="Back to family" disabled={busy} onPress={back} />
    </>
  );

  const others = family.members.filter(member => !member.self);
  return (
    <>
      <View style={styles.banner}>
        <View style={styles.row}>
          <Users size={22} color={colors.accent} />
          <Text style={[ui.heading, ui.grow, { color: colors.surface }]}>{family.name}</Text>
        </View>
        <Text style={{ color: colors.accent, marginTop: 10 }}>
          {owner ? 'Owner' : 'Member'} · {family.members.length} {others.length ? 'people' : 'person'}
        </Text>
      </View>
      <Text style={ui.label}>Your sharing</Text>
      <View style={ui.panel}>
        <Pressable accessibilityRole="button" accessibilityLabel="Edit sharing settings" disabled={busy}
          style={styles.row} onPress={() => setPage('sharing')}>
          <ShieldCheck size={23} color={colors.primary} />
          <View style={ui.grow}>
            <Text style={styles.name}>{me.paused ? 'Paused · ' : ''}{visibilityLabel(me.visibility)}</Text>
            <Text style={ui.subtitle}>{share ? 'Included' : 'Private'} by default{me.paused && ' when active'}</Text>
          </View>
          <ChevronRight size={20} color={colors.inkMuted} />
        </Pressable>
        {me.visibility === 'details' && <Text style={ui.subtitle}>
          {others.filter(m => m.details_granted).length} of {others.length} can see individual expenses{me.paused && ' when active'}. Manage access below.
        </Text>}
        <View style={styles.row}>
          <Link label="Edit sharing" disabled={busy} onPress={() => setPage('sharing')} />
          <Link label={me.paused ? 'Resume' : 'Pause'} disabled={busy} onPress={() => setConfirm({
            label: me.paused ? 'Resume sharing' : 'Pause sharing',
            description: me.paused
              ? 'Restore access to included spending at your saved level, including past expenses from your time together and recurring entries.'
              : 'Hide all your spending, including history. New manual entries stay private. Existing schedules keep their settings for when you resume.',
            change: { action: 'preferences', paused: !me.paused, share_by_default: share, visibility: me.visibility },
          })} />
        </View>
      </View>
      {owner && (
        <>
          <Action label="Invite family" tone="accent" disabled={busy} onPress={() => setPage('invite')} />
          {family.requests.length > 0 && <Text style={ui.label}>Join requests · {family.requests.length}</Text>}
          {family.requests.map(request => (
            <View key={request.id} style={[ui.panel, styles.card]}>
              <Text style={styles.name}>{request.name}</Text>
              <Text style={ui.subtitle}>Verify reference {reference(request.id)} with them first.</Text>
              <View style={styles.row}>
                <Link label="Deny" danger disabled={busy} onPress={() => save({ action: 'deny', id: request.id })} />
                <Link label="Approve" disabled={busy} onPress={() => setConfirm({
                  label: 'Approve ' + request.name,
                  description: 'Confirm reference ' + reference(request.id) + '. They’ll see included spending from approval onward at each person’s sharing level. Individual expenses need separate permission.',
                  change: { action: 'approve', id: request.id },
                })} />
              </View>
            </View>
          ))}
        </>
      )}
      <ErrorNotice message={error} />
      <Text style={ui.label}>Members</Text>
      {family.members.map(member => (
        <MemberCard key={member.id} member={member} isOwner={member.id === family.owner_id} me={me}
          owner={owner} busy={busy} confirm={setConfirm} />
      ))}
      {owner && <Link label="Rename family" disabled={busy} onPress={() => { setName(family.name); setPage('rename'); }} />}
      {owner && !!others.length && <Text style={ui.subtitle}>To leave without ending the family, transfer ownership to another member first.</Text>}
      <Link label={owner ? 'Dissolve family' : 'Leave family'} danger disabled={busy} onPress={() => setConfirm({
        label: owner ? 'Dissolve family' : 'Leave family', danger: true,
        description: (owner ? 'Everyone will disconnect. Invitations and requests will end.' : 'You and your family will lose access to each other’s spending.') +
          ' Personal records stay intact. Rejoining won’t restore previous sharing.',
        change: { action: owner ? 'dissolve' : 'leave' },
        success: owner ? 'Family dissolved. All personal expenses are safe.' : 'You left the family. Your expenses are private.',
      })} />
    </>
  );
}

function reference(id: string) {
  return id.slice(0, 8).toUpperCase();
}

function MemberCard({ member, isOwner, me, owner, busy, confirm }: {
  member: FamilyMember; isOwner: boolean; me: FamilyMember; owner: boolean; busy: boolean;
  confirm: (choice: Confirmation) => void;
}) {
  const { id, name, self, paused, visibility, details_granted } = member;
  const access = me.visibility === 'details' && !self;
  return (
    <View style={[ui.panel, styles.card]}>
      <Text style={styles.name}>{name}{self && ' (you)'}{isOwner && ' · Owner'}</Text>
      <Text style={ui.subtitle}>{paused ? 'Sharing paused' : visibilityLabel(visibility)} · Ref {reference(id)}</Text>
      {access && <Link disabled={busy} label={details_granted ? 'Stop sharing individual expenses' : 'Share individual expenses'}
        onPress={() => confirm({
          label: details_granted ? 'Stop individual access' : 'Share individual expenses',
          description: name + ' (' + reference(id) + ')' + (details_granted
            ? ' will see only your totals, without categories or individual purchases.'
            : ' will see the title, date, amount and category of each included purchase since you’ve both been members, plus future ones. Private purchases stay hidden.') +
              (me.paused ? ' Sharing is paused until you resume.' : ''),
          change: { action: details_granted ? 'ungrant' : 'grant', id },
        })} />}
      {owner && !self && (
        <View style={styles.row}>
          <Link label="Transfer ownership" disabled={busy} onPress={() => confirm({
            label: 'Transfer ownership', description: name + ' (' + reference(id) + ') will manage requests, members and invitations. You’ll stay a member. The current link and pending requests will be canceled.',
            change: { action: 'transfer', id },
          })} />
          <Link label="Remove" danger disabled={busy} onPress={() => confirm({
            label: 'Remove member', danger: true,
            description: name + ' (' + reference(id) + ') will lose family access. Their spending will disappear from family totals. Personal records won’t be deleted.',
            change: { action: 'remove', id },
          })} />
        </View>
      )}
    </View>
  );
}

function Invitations({ invite, save, confirm, busy, error }: {
  invite: Family['invite']; save: Save; confirm: (choice: Confirmation) => void;
  busy: boolean; error: string | null;
}) {
  const [status, setStatus] = useState<string | null>(null);
  const active = invite && Date.parse(invite.expires_at) > Date.now();
  const copy = async (value: string, label: string) => {
    try {
      setStatus(await Clipboard.setStringAsync(value) ? label + ' copied.' : 'Select the text to copy manually.');
    } catch {
      setStatus('Select the text to copy manually.');
    }
  };
  const share = async (url: string, code: string) => {
    try {
      await Share.share({ message: 'Request to join my family in Tallo. Open the link or enter the code in Family.\n' + url + '\nCode: ' + code });
    } catch {
      setStatus('Could not open sharing. Copy the code or link instead.');
    }
  };
  const replace = (rotate: boolean) => confirm({
    label: rotate ? 'Replace invitation' : 'Revoke invitation',
    description: 'The current link and code will stop working. All pending requests will be canceled. Members stay connected.',
    danger: true, change: { action: rotate ? 'rotate' : 'revoke' },
  });

  return (
    <>
      <Text style={ui.heading}>Invite family</Text>
      <Text style={ui.subtitle}>Only share with people you trust. You must approve each request.</Text>
      {active ? (
        <>
          <Text selectable style={styles.code} adjustsFontSizeToFit numberOfLines={1}>{formatInviteCode(invite.token)}</Text>
          <Text selectable style={ui.subtitle}>{inviteUrl(invite.token)}</Text>
          <Text style={ui.subtitle}>Reusable until {new Date(invite.expires_at).toLocaleString()}</Text>
          <View style={styles.row}>
            <Link label="Copy code" disabled={busy} onPress={() => copy(formatInviteCode(invite.token), 'Code')} />
            <Link label="Copy link" disabled={busy} onPress={() => copy(inviteUrl(invite.token), 'Link')} />
          </View>
          {status && <Text accessibilityLiveRegion="polite" style={ui.subtitle}>{status}</Text>}
          {Platform.OS !== 'web' && <Action label="Share invitation" icon={<Share2 size={18} color={colors.surface} />}
            disabled={busy} onPress={() => share(inviteUrl(invite.token), formatInviteCode(invite.token))} />}
          <View style={styles.row}>
            <Link label="Replace" disabled={busy} onPress={() => replace(true)} />
            <Link label="Revoke" disabled={busy} danger onPress={() => replace(false)} />
          </View>
        </>
      ) : <Action label="Create 7-day invite" disabled={busy} onPress={() => save({ action: 'rotate' })} />}
      <ErrorNotice message={error} />
    </>
  );
}

function Link({ label, danger, disabled, onPress }: {
  label: string; danger?: boolean; disabled: boolean; onPress: () => void;
}) {
  return (
    <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress}
      style={({ pressed }) => [ui.link, { flexGrow: 1, flexShrink: 1 }, (disabled || pressed) && ui.pressed]}>
      <Text style={[ui.linkText, danger && { color: colors.danger }]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  banner: { padding: 20, backgroundColor: colors.primaryDark, borderRadius: radii.medium },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  card: { marginBottom: 8 },
  name: { fontSize: 16, fontWeight: '700', color: colors.ink },
  code: { padding: 12, marginTop: 18, borderRadius: radii.small, backgroundColor: colors.primarySoft,
    color: colors.primaryDark, fontSize: 16, fontWeight: '800', textAlign: 'center' },
});
