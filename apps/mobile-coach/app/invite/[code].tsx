import { StyleSheet, Text } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { Card, Screen, useInvitePreviewQuery } from '@fitapp/mobile-core';
import { api } from '../../src/runtime';

export default function InviteScreen() {
  const params = useLocalSearchParams<{ code: string }>();
  const code = typeof params.code === 'string' ? params.code : null;
  const query = useInvitePreviewQuery(api, code);
  return <Screen><Text style={styles.title}>Convite Ascenda Coach</Text><Card>
    {query.isPending ? <Text>Validando convite…</Text> : null}
    {query.isError ? <Text style={styles.error}>Convite inválido ou expirado.</Text> : null}
    {query.data ? <Text>Convite {query.data.invite.kind} válido até {new Date(query.data.invite.expires_at).toLocaleDateString()}.</Text> : null}
    <Text style={styles.note}>O resgate mantém a autorização no servidor e será conectado ao fluxo de identidade do aluno.</Text>
  </Card></Screen>;
}

const styles = StyleSheet.create({ title: { fontSize: 30, fontWeight: '800', color: '#17202A', marginTop: 48 }, error: { color: '#B42318' }, note: { color: '#667085', fontSize: 12, lineHeight: 18 } });
