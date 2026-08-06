import { useState } from 'react';
import { StyleSheet, Text } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Card, PrimaryButton, Screen, useInvitePreviewQuery, useMobileAuth } from '@fitapp/mobile-core';
import { api } from '../../src/runtime';

export default function InviteScreen() {
  const params = useLocalSearchParams<{ code: string }>();
  const code = typeof params.code === 'string' ? params.code : null;
  const query = useInvitePreviewQuery(api, code);
  const router = useRouter();
  const { session } = useMobileAuth();
  const [error, setError] = useState<string | null>(null);
  const [redeeming, setRedeeming] = useState(false);

  async function redeem() {
    if (!code) return;
    setRedeeming(true);
    setError(null);
    try {
      await api.redeemInvite(code);
      router.replace('/(app)');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Não foi possível resgatar o convite.');
    } finally {
      setRedeeming(false);
    }
  }
  return <Screen><Text style={styles.title}>Convite Ascenda</Text><Card>
    {query.isPending ? <Text>Validando convite…</Text> : null}
    {query.isError ? <Text style={styles.error}>Convite inválido ou expirado.</Text> : null}
    {query.data ? <Text>Convite de {query.data.invite.kind === 'student_invite' ? 'aluno' : 'conexão'} válido até {new Date(query.data.invite.expires_at).toLocaleDateString()}.</Text> : null}
    {query.data && !session ? <PrimaryButton label="Entrar para continuar" onPress={() => router.push({ pathname: '/(auth)', params: { invite: code ?? '' } })} /> : null}
    {query.data && session ? <PrimaryButton label={redeeming ? 'Resgatando…' : 'Aceitar convite'} onPress={() => void redeem()} disabled={redeeming} /> : null}
    {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
    <Text style={styles.note}>O código é usado uma única vez e vincula este aluno ao coach, sem expor dados pessoais.</Text>
  </Card></Screen>;
}

const styles = StyleSheet.create({ title: { fontSize: 30, fontWeight: '800', color: '#17202A', marginTop: 48 }, error: { color: '#B42318' }, note: { color: '#667085', fontSize: 12, lineHeight: 18 } });
