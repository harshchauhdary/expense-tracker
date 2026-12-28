import { useState } from 'react';
import { Pressable, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { CheckCircle2, Circle } from 'lucide-react-native';
import { previewFamily, type Visibility } from '../cloud/family';
import { Action, ErrorNotice, ui } from '../components/Controls';
import { errorMessage } from '../domain/errors';
import { parseInvite } from '../domain/invites';
import { colors } from '../theme';

const levels = {
  totals: ['Totals only', 'Daily amounts and counts by currency.'],
  categories: ['Categories', 'Totals plus spending by category.'],
  details: ['Individual expenses', 'Totals for everyone. Only people you choose can see categories, titles, dates and amounts.'],
} as const;

export function visibilityLabel(level: Visibility) {
  return levels[level][0];
}

type Choice = { visibility: Visibility; share_by_default: boolean };

export function SharingForm({ initial, onSave, label, busy, error, disabled }: {
  initial?: Choice;
  onSave: (choice: Choice) => void;
  disabled?: boolean;
  label: string;
  busy: boolean;
  error: string | null;
}) {
  const [visibility, setVisibility] = useState<Visibility | null>(initial?.visibility ?? null);
  const [share, setShare] = useState(initial?.share_by_default ?? false);
  return (
    <>
      <Text style={ui.label}>What can family members see?</Text>
      <View style={{ gap: 8 }}>
        {(Object.keys(levels) as Visibility[]).map(level => {
          const checked = level === visibility;
          const Icon = checked ? CheckCircle2 : Circle;
          return (
            <Pressable key={level} accessibilityRole="radio" accessibilityState={{ checked }} disabled={busy}
              onPress={() => setVisibility(level)} style={[ui.panel, styles.row, checked && ui.selected]}>
              <Icon size={20} color={checked ? colors.primary : colors.inkMuted} />
              <View style={ui.grow}>
                <Text style={styles.name}>{visibilityLabel(level)}</Text>
                <Text style={ui.subtitle}>{levels[level][1]}</Text>
              </View>
            </Pressable>
          );
        })}
      </View>
      <View style={[styles.row, { marginTop: 20 }]}>
        <Text style={[styles.name, ui.grow]}>Include new expenses by default</Text>
        <Switch accessibilityLabel="Include new expenses by default" disabled={busy}
          trackColor={{ true: colors.primary }} value={share} onValueChange={setShare} />
      </View>
      <Text style={ui.subtitle}>You can change this for each expense. Private expenses never count.</Text>
      <Text style={ui.note}>
        {initial
          ? 'This also changes access to previously shared expenses. Your default only affects new entries.'
          : 'Past expenses stay private. All members see your display name and included spending from when you’re both members.'}
        {visibility === 'details' && (initial?.visibility === 'details'
          ? ' You control individual access in Members.'
          : ' After connecting, choose each person in Members. Until then, they see totals only.')}
        {initial?.visibility === 'details' && visibility !== 'details' && ' This clears all individual access.'}
      </Text>
      <ErrorNotice message={error} />
      <Action label={busy ? 'Saving…' : label} disabled={busy || disabled || !visibility ||
          (initial?.visibility === visibility && initial.share_by_default === share)}
        onPress={() => visibility && onSave({ visibility, share_by_default: share })} />
    </>
  );
}

export function StartFamily({ invite, onSubmit, busy, error }: {
  invite: string | null;
  onSubmit: (value: ({ name: string } | { token: string }) & Choice) => void;
  busy: boolean;
  error: string | null;
}) {
  const [joining, setJoining] = useState(!!invite);
  const [name, setName] = useState('');
  const [code, setCode] = useState(invite ?? '');
  const [checking, setChecking] = useState(false);
  const [issue, setIssue] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ name: string; token: string } | null>(null);

  async function check() {
    const token = parseInvite(code);
    if (!token) return setIssue('Paste a Tallo family link or enter a 24-character code.');
    setIssue(null);
    setChecking(true);
    try {
      setPreview({ token, name: await previewFamily(token) });
    } catch (e) {
      setIssue(errorMessage(e, 'Could not check the invitation. Try again.'));
    } finally {
      setChecking(false);
    }
  }

  if (joining && !preview) return (
    <>
      <Text style={ui.label}>Invite code or link</Text>
      <TextInput accessibilityLabel="Invite code or link" autoCapitalize="none" autoCorrect={false}
        style={ui.input} value={code} editable={!checking} maxLength={240} placeholder="Paste a code or link"
        placeholderTextColor={colors.inkMuted} onChangeText={value => { setCode(value); setIssue(null); }} />
      <ErrorNotice message={issue} />
      <Action label={checking ? 'Checking…' : 'Preview family'} disabled={checking || !code.trim()} onPress={check} />
      <Pressable accessibilityRole="button" style={ui.link} disabled={checking} onPress={() => setJoining(false)}>
        <Text style={ui.linkText}>Create a family instead</Text>
      </Pressable>
    </>
  );

  return (
    <>
      {joining ? (
        <>
          <Text style={ui.title}>{preview?.name}</Text>
          <Text style={ui.subtitle}>The owner sees your display name and must approve you before sharing starts.</Text>
        </>
      ) : (
        <>
          <Text style={ui.label}>Family name</Text>
          <TextInput accessibilityLabel="Family name" autoCapitalize="words" maxLength={60} value={name}
            onChangeText={setName} style={ui.input} editable={!busy} placeholder="e.g. Our home" placeholderTextColor={colors.inkMuted} />
        </>
      )}
      <SharingForm label={joining ? 'Request to join' : 'Create family'} busy={busy} disabled={!joining && !name.trim()}
        error={error} onSave={settings => onSubmit(joining && preview
          ? { token: preview.token, ...settings }
          : { name: name.trim(), ...settings })} />
      <Pressable accessibilityRole="button" style={ui.link} disabled={busy}
        onPress={() => { setJoining(true); setPreview(null); setIssue(null); }}>
        <Text style={ui.linkText}>{joining ? 'Use a different invitation' : 'Join with a code or link'}</Text>
      </Pressable>
    </>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  name: { color: colors.ink, fontSize: 15, fontWeight: '700' },
});
