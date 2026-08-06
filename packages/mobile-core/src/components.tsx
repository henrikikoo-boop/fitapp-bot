import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { ReactNode } from 'react';
import { mobileTheme } from './theme';

export function Screen({ children }: { children: ReactNode }) {
  return <View style={styles.screen}>{children}</View>;
}

export function Card({ children }: { children: ReactNode }) {
  return <View style={styles.card}>{children}</View>;
}

export function PrimaryButton({ label, onPress, disabled = false }: { label: string; onPress: () => void; disabled?: boolean }) {
  return <Pressable accessibilityRole="button" accessibilityLabel={label} disabled={disabled} onPress={onPress} style={[styles.button, disabled && styles.disabled]}>
    <Text style={styles.buttonText}>{label}</Text>
  </Pressable>;
}

export const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: mobileTheme.colors.background, padding: mobileTheme.spacing.lg, gap: mobileTheme.spacing.md },
  card: { backgroundColor: mobileTheme.colors.surface, borderRadius: 16, padding: mobileTheme.spacing.lg, borderWidth: 1, borderColor: mobileTheme.colors.border, gap: mobileTheme.spacing.sm },
  button: { minHeight: 48, borderRadius: 12, backgroundColor: mobileTheme.colors.primary, alignItems: 'center', justifyContent: 'center', paddingHorizontal: mobileTheme.spacing.lg },
  disabled: { opacity: 0.5 },
  buttonText: { color: mobileTheme.colors.primaryText, fontWeight: '700' },
});
