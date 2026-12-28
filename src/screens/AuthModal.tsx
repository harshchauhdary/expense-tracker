import { useState } from 'react';
import { Platform, Pressable, Text, TextInput } from 'react-native';
import { Action, ErrorNotice, type ModalProps, Sheet, ui } from '../components/Controls';
import { PasswordInput } from '../components/PasswordInput';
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
    <Sheet title={registering ? 'Create account' : 'Sign in'} busy={submitting} onClose={onClose}>
      {!configured ? (
        <Text style={ui.note}>Sign-in is unavailable in this offline build.</Text>
      ) : (
        <>
          {confirmingEmail && <Text accessibilityLiveRegion="polite" style={ui.note}>Check your email to confirm your account, then sign in.</Text>}

          <Text style={ui.label}>Email</Text>
          <TextInput accessibilityLabel="Email" autoCapitalize="none" autoCorrect={false}
            autoComplete={Platform.OS === 'android' && registering ? 'username-new' : 'username'} importantForAutofill="yes"
            keyboardType="email-address" editable={!submitting} onChangeText={setEmail} placeholder="you@example.com"
            placeholderTextColor={colors.inkMuted} style={ui.input} value={email} />
          <PasswordInput key={registering ? 'new' : 'current'} label="Password" newPassword={registering}
            value={password} onChangeText={setPassword} busy={submitting} onSubmit={submit}
            placeholder={registering ? 'At least 8 characters' : 'Enter your password'} />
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
