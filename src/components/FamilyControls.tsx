import { Pressable, StyleSheet, Switch, Text, View } from 'react-native';
import { LockKeyhole, Users } from 'lucide-react-native';
import { useFamily } from '../context/FamilyContext';
import { colors, radii } from '../theme';
import { ui } from './Controls';

export function ScopeSwitch() {
  const { self, combined, showFamily } = useFamily();
  if (!self) return null;
  return <View style={styles.switcher}>
    {['Personal', 'Family'].map((label, index) => {
      const selected = combined === (index === 1);
      return <Pressable key={label} accessibilityRole="radio" accessibilityState={{ checked: selected }}
        onPress={() => { if (!selected) showFamily(!combined); }}
        style={[ui.grow, styles.choice, selected && styles.selected]}>
        <Text style={[ui.linkText, selected && styles.active]}>{label}</Text>
      </Pressable>;
    })}
  </View>;
}

export function ShareToggle({ value, onChange, future, disabled }: {
  value: boolean; onChange: (next: boolean) => void; future?: boolean; disabled?: boolean;
}) {
  const { self } = useFamily();
  if (!self) return null;
  const Icon = value ? Users : LockKeyhole;
  const label = future ? 'Share future entries' : 'Share with family';
  return <View style={styles.row}>
    <Icon size={17} color={colors.primary} />
    <View style={ui.grow}>
      <Text style={styles.label}>{label}</Text>
      <Text style={ui.subtitle}>{!value ? 'Private' : self.paused ? 'Sharing paused' :
        self.visibility === 'details' ? 'Details for approved people' :
        self.visibility === 'categories' ? 'Totals and categories' : 'Totals only'}</Text>
    </View>
    <Switch accessibilityLabel={label} value={value} disabled={disabled || (self.paused && !value)}
      trackColor={{ true: colors.primary }} onValueChange={onChange} />
  </View>;
}

const styles = StyleSheet.create({
  switcher: { flexDirection: 'row', padding: 4, marginBottom: 18, backgroundColor: colors.primarySoft, borderRadius: radii.medium },
  choice: { minHeight: 42, justifyContent: 'center', borderRadius: radii.small },
  selected: { backgroundColor: colors.primaryDark },
  active: { color: colors.surface },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 16 },
  label: { color: colors.ink, fontWeight: '700', fontSize: 14 },
});
