import { useState } from 'react';
import { StyleSheet, Text, TextInput } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Card, PrimaryButton, Screen, useMobileAuth } from '@fitapp/mobile-core';

export default function LoginScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ invite?: string }>();
  const { signIn } = useMobileAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    setError(null);
    const result = await signIn(email, password);
    if (result.error) setError(result.error.message);
    else router.replace(params.invite ? `/invite/${params.invite}` : '/(app)');
  }

  return <Screen><Text style={styles.title}>Ascenda</Text><Card>
    <Text style={styles.subtitle}>Entrar como aluno</Text>
    <TextInput accessibilityLabel="E-mail" autoCapitalize="none" keyboardType="email-address" placeholder="seu@email.com" value={email} onChangeText={setEmail} style={styles.input} />
    <TextInput accessibilityLabel="Senha" placeholder="Senha" secureTextEntry value={password} onChangeText={setPassword} style={styles.input} />
    {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
    <PrimaryButton label="Entrar" onPress={() => void submit()} disabled={!email.trim() || password.length < 6} />
  </Card></Screen>;
}

const styles = StyleSheet.create({
  title: { fontSize: 32, fontWeight: '800', color: '#17202A', marginTop: 48 },
  subtitle: { fontSize: 20, fontWeight: '700', color: '#17202A' },
  input: { minHeight: 48, borderWidth: 1, borderColor: '#D0D5DD', borderRadius: 10, paddingHorizontal: 12, color: '#17202A' },
  error: { color: '#B42318' },
});
