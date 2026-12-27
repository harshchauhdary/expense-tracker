import { StyleSheet, Text, View } from 'react-native';
import { colors, spacing } from '../theme';

interface EmptyStateProps {
  emoji: string;
  title: string;
  message: string;
}

export function EmptyState({ emoji, title, message }: EmptyStateProps) {
  return (
    <View style={styles.container}>
      <Text style={styles.emoji}>{emoji}</Text>
      <Text style={styles.title}>{title}</Text>
      <Text style={styles.message}>{message}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { alignItems: 'center', paddingHorizontal: spacing.xl, paddingVertical: 52 },
  emoji: { fontSize: 36, marginBottom: spacing.md },
  title: { color: colors.ink, fontSize: 18, fontWeight: '700', marginBottom: 6 },
  message: { color: colors.inkMuted, fontSize: 14, lineHeight: 21, textAlign: 'center' },
});
