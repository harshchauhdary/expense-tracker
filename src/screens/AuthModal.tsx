import { useState } from 'react';
import { Pressable, Text, TextInput } from 'react-native';
import { Cloud } from 'lucide-react-native';
import { Action, ErrorNotice, type ModalProps, Sheet, ui } from '../components/Controls';
import { useAuth } from '../context/AuthContext';
import { colors } from '../theme';

export function AuthModal({ visible, onClose }: ModalProps) {
  return visible ? <AuthForm onClose={onClose} /> : null;
}

function AuthForm({ onClose }: { onClose: () => void }) {
  const { configured, signIn, signUp } = useAuth();
  const [registering, setRegistering] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [confirmingEmail, setConfirmingEmail] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const submit = async () => {
    if (!configured || submitting) return;
    setConfirmingEmail(false);
    if (!email.trim() || !password) return setError('Enter your email and password.');
    if (registering && password.length < 8) return setError('Use at least 8 characters for your password.');
    setSubmitting(true);
    setError(null);
    try {
      const result = await (registering ? signUp : signIn)(email.trim(), password);
      if (result.error) return setError(result.error);
      setPassword('');
      if (result.needsEmailConfirmation) {
        setConfirmingEmail(true);
        setRegistering(false);
      } else {
        onClose();
      }
    } catch {
      setError('Could not reach the account service. Check your connection and try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Sheet title="Cloud sync" busy={submitting} onClose={onClose}>
      {!configured ? (
        <Text style={ui.note}>This version works offline. Signing in and joining groups require a build with cloud sync enabled.</Text>
      ) : (
        <>
          <Cloud size={36} color={colors.primary} style={{ marginVertical: 16 }} />
          <Text style={ui.title}>{registering ? 'Create an account' : 'Welcome back'}</Text>
          <Text style={ui.subtitle}>Sync across devices and share group expenses. Guest entries stay on this device until you import them in Settings.</Text>
          {confirmingEmail && <Text accessibilityLiveRegion="polite" style={ui.note}>Check your email to confirm your account, then sign in.</Text>}

          <Text style={ui.label}>Email</Text>
          <TextInput accessibilityLabel="Email" autoCapitalize="none" autoComplete="email" autoCorrect={false}
            keyboardType="email-address" editable={!submitting} onChangeText={setEmail} placeholder="you@example.com"
            placeholderTextColor={colors.inkMuted} style={ui.input} value={email} />
          <Text style={ui.label}>Password</Text>
          <TextInput accessibilityLabel="Password" autoCapitalize="none" autoCorrect={false} editable={!submitting}
            autoComplete={registering ? 'new-password' : 'current-password'} onChangeText={setPassword}
            placeholder={registering ? 'At least 8 characters' : 'Enter your password'} placeholderTextColor={colors.inkMuted}
            secureTextEntry style={ui.input} value={password} onSubmitEditing={submit} />
          <ErrorNotice message={error} />
          <Action disabled={submitting} onPress={submit}
            label={submitting ? 'Please wait…' : registering ? 'Create account' : 'Sign in'} />
          <Pressable accessibilityRole="button" disabled={submitting} style={ui.link} onPress={() => {
            setRegistering(!registering);
            setPassword('');
            setConfirmingEmail(false);
            setError(null);
          }}>
            <Text style={ui.linkText}>{registering ? 'Already have an account? Sign in' : 'New here? Create an account'}</Text>
          </Pressable>
        </>
      )}
    </Sheet>
  );
}
