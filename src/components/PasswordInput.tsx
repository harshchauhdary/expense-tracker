import { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Eye, EyeOff } from 'lucide-react-native';
import { colors } from '../theme';
import { ui } from './Controls';

interface PasswordInputProps {
  label: string;
  value: string;
  onChangeText: (value: string) => void;
  busy: boolean;
  newPassword?: boolean;
  placeholder?: string;
  onSubmit?: () => void;
}

export function PasswordInput({ label, value, onChangeText, busy, newPassword, placeholder, onSubmit }: PasswordInputProps) {
  const [visible, setVisible] = useState(false);
  const Icon = visible ? EyeOff : Eye;
  return (
    <>
      <Text style={ui.label}>{label}</Text>
      <View style={styles.field}>
        <TextInput accessibilityLabel={label} autoCapitalize="none" autoCorrect={false} editable={!busy}
          autoComplete={newPassword ? 'new-password' : 'current-password'} importantForAutofill="yes"
          onChangeText={onChangeText} placeholder={placeholder} placeholderTextColor={colors.inkMuted}
          secureTextEntry={!visible} style={[ui.input, styles.input]} value={value} onSubmitEditing={onSubmit} />
        <Pressable accessibilityRole="button" accessibilityLabel={(visible ? 'Hide ' : 'Show ') + label.toLowerCase()}
          style={[ui.iconButton, styles.toggle]} disabled={busy} onPress={() => setVisible(!visible)}>
          <Icon color={colors.inkMuted} size={20} />
        </Pressable>
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  field: { justifyContent: 'center' },
  input: { paddingRight: 50 },
  toggle: { position: 'absolute', right: 2 },
});
