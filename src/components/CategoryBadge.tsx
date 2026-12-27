import { StyleSheet, Text, View } from 'react-native';
import type { Category } from '../domain/models';
import { colors, radii } from '../theme';

interface CategoryBadgeProps {
  category?: Category;
  compact?: boolean;
}

export function CategoryBadge({ category, compact = false }: CategoryBadgeProps) {
  return (
    <View style={[styles.badge, compact && styles.compact, { backgroundColor: `${category?.color ?? '#90A4AE'}20` }]}>
      <Text style={styles.icon}>{category?.icon ?? '✨'}</Text>
      {!compact && <Text style={styles.label}>{category?.name ?? 'Other'}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    alignItems: 'center',
    alignSelf: 'flex-start',
    borderRadius: radii.pill,
    flexDirection: 'row',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  compact: {
    height: 42,
    justifyContent: 'center',
    paddingHorizontal: 0,
    width: 42,
  },
  icon: { fontSize: 17 },
  label: { color: colors.ink, fontSize: 13, fontWeight: '600' },
});
