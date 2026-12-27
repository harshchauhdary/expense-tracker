import { type ReactNode } from 'react';
import {
  KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View,
} from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { Check, Plus, X } from 'lucide-react-native';
import { colors, radii, spacing } from '../theme';

export const ui = StyleSheet.create({
  screen: { paddingHorizontal: 20, paddingTop: 24, paddingBottom: 32 },
  header: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, marginBottom: spacing.lg },
  grow: { flex: 1, minWidth: 0 },
  title: { color: colors.ink, fontSize: 31, fontWeight: '800', letterSpacing: -1 },
  subtitle: { color: colors.inkMuted, fontSize: 14, lineHeight: 21, marginTop: 4 },
  heading: { color: colors.ink, fontSize: 18, fontWeight: '700' },
  iconButton: { alignItems: 'center', justifyContent: 'center', width: 48, height: 48, borderRadius: 24 },
  pressed: { opacity: 0.65 },
  panel: { backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radii.medium, borderWidth: 1, padding: spacing.md },
  label: { color: colors.ink, fontSize: 14, fontWeight: '700', marginBottom: 8, marginTop: 20 },
  input: { backgroundColor: colors.surface, borderColor: '#C6D0C8', borderRadius: radii.small, borderWidth: 1, color: colors.ink, fontSize: 16, padding: 14 },
  options: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  option: { minHeight: 46, minWidth: 46, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: radii.small },
  selected: { backgroundColor: colors.primarySoft, borderColor: colors.primary },
  note: { backgroundColor: colors.primarySoft, color: colors.primaryDark, borderRadius: radii.small, fontSize: 14, lineHeight: 20, marginTop: 14, padding: 14 },
  error: { color: colors.danger, fontSize: 14, lineHeight: 20, marginTop: 12 },
  action: { minHeight: 50, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 8, borderRadius: radii.medium, marginTop: 16, paddingHorizontal: 14, paddingVertical: 14 },
  actionLabel: { fontSize: 16, fontWeight: '700', textAlign: 'center', flexShrink: 1 },
  link: { minHeight: 46, justifyContent: 'center', paddingHorizontal: 8 },
  linkText: { color: colors.primary, fontSize: 14, fontWeight: '700', textAlign: 'center' },
});

export function ScreenHeader({ title, subtitle, addLabel, onAdd }: {
  title: string; subtitle?: string; addLabel?: string; onAdd?: () => void;
}) {
  return (
    <View style={ui.header}>
      <View style={ui.grow}>
        <Text accessibilityRole="header" style={ui.title}>{title}</Text>
        {subtitle && <Text style={ui.subtitle}>{subtitle}</Text>}
      </View>
      {onAdd && (
        <Pressable accessibilityRole="button" accessibilityLabel={addLabel} onPress={onAdd}
          style={({ pressed }) => [ui.iconButton, { backgroundColor: colors.primaryDark }, pressed && ui.pressed]}>
          <Plus color={colors.accent} size={25} />
        </Pressable>
      )}
    </View>
  );
}

export interface ModalProps { visible: boolean; onClose: () => void }

export function Sheet({ onClose, title, busy = false, children }: {
  onClose: () => void; title: string; busy?: boolean; children: ReactNode;
}) {
  return (
    <Modal animationType="slide" presentationStyle="pageSheet" onRequestClose={() => { if (!busy) onClose(); }}>
      <SafeAreaProvider style={{ backgroundColor: colors.background }}>
        <SafeAreaView style={ui.grow}>
          <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={ui.grow}>
            <View style={styles.sheetHeader}>
              <Text accessibilityRole="header" style={[ui.heading, ui.grow]}>{title}</Text>
              <Pressable accessibilityRole="button" accessibilityLabel="Close" disabled={busy} onPress={onClose}
                style={({ pressed }) => [ui.iconButton, { backgroundColor: colors.surfaceMuted }, (busy || pressed) && ui.pressed]}>
                <X size={21} color={colors.ink} />
              </Pressable>
            </View>
            <ScrollView keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag"
              contentContainerStyle={[ui.screen, styles.sheetBody]}>
              {children}
            </ScrollView>
          </KeyboardAvoidingView>
        </SafeAreaView>
      </SafeAreaProvider>
    </Modal>
  );
}

export function Action({ label, disabled, onPress, icon, tone = 'primary' }: {
  label: string; disabled?: boolean; onPress: () => void; icon?: ReactNode;
  tone?: 'primary' | 'accent' | 'danger';
}) {
  const backgroundColor = tone === 'accent' ? colors.accent : tone === 'danger' ? colors.danger : colors.primaryDark;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} disabled={disabled} onPress={onPress}
      style={({ pressed }) => [ui.action, { backgroundColor }, (disabled || pressed) && ui.pressed]}>
      {icon}
      <Text style={[ui.actionLabel, { color: tone === 'accent' ? colors.primaryDark : colors.surface }]}>{label}</Text>
    </Pressable>
  );
}

export function ErrorNotice({ message }: { message: string | null }) {
  return message ? <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={ui.error}>{message}</Text> : null;
}

const palette = {
  Forest: '#1D6B4F', Blue: '#4673C8', Violet: '#8A5BB7', Coral: '#D26855',
  Ochre: '#C5902F', Teal: '#239888', Rose: '#D14877', Slate: '#607D8B',
};
export const defaultColor = palette.Forest;

export function ColorOptions({ value, onChange }: { value: string; onChange: (color: string) => void }) {
  return (
    <>
      <Text style={ui.label}>Color</Text>
      <View style={ui.options}>
        {Object.entries(palette).map(([label, color]) => (
          <Pressable accessibilityRole="radio" accessibilityLabel={label} accessibilityState={{ checked: value === color }}
            key={color} onPress={() => onChange(color)} style={[ui.option, { backgroundColor: color }]}>
            {value === color && <Check color={colors.surface} size={22} strokeWidth={3} />}
          </Pressable>
        ))}
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  sheetHeader: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 20, paddingVertical: 10, gap: 16, width: '100%', alignSelf: 'center', maxWidth: 580 },
  sheetBody: { maxWidth: 580, width: '100%', alignSelf: 'center', paddingTop: 4 },
});
