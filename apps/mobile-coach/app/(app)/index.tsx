import { Redirect, useRouter } from 'expo-router';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Card, PrimaryButton, Screen, useCoachSummaryQuery, useMobileAuth } from '@fitapp/mobile-core';
import { api } from '../../src/runtime';

export default function CoachHome() {
  const { session, signOut } = useMobileAuth();
  const router = useRouter();
  const summary = useCoachSummaryQuery(api, Boolean(session));
  if (!session) return <Redirect href="/(auth)" />;
  const data = summary.data;
  return <Screen><ScrollView contentContainerStyle={styles.content}>
    <View style={styles.header}><View><Text style={styles.eyebrow}>ASCENDA COACH</Text><Text style={styles.title}>{data?.coach.full_name ? `Bom dia, ${data.coach.full_name.split(' ')[0]}` : 'Decisões do dia'}</Text><Text style={styles.muted}>Fila de decisões da sua carteira</Text></View><Text style={styles.bell}>🔔</Text></View>
    {summary.isPending ? <Card><Text>Carregando sua fila…</Text></Card> : null}
    {summary.isError ? <Card><Text accessibilityRole="alert" style={styles.error}>Não foi possível carregar a fila. Tente novamente.</Text><PrimaryButton label="Tentar novamente" onPress={() => void summary.refetch()} /></Card> : null}
    {data ? <>
      <View style={styles.counterGrid}>{[
        ['Alunos', data.counters.active_students, '#176B5B'],
        ['Em risco', data.counters.at_risk, '#B42318'],
        ['Revisar', data.counters.pending_reviews, '#8A6100'],
        ['Mensagens', data.counters.unread_messages, '#344054'],
      ].map(([label, value, color]) => <Card key={String(label)}><Text style={styles.counter} accessibilityLabel={`${label}: ${value}`}><Text style={{ color: String(color) }}>{value}</Text></Text><Text style={styles.muted}>{label}</Text></Card>)}</View>
      <Text style={styles.section}>AGORA</Text>
      {data.queue.length === 0 ? <Card><Text style={styles.empty}>Nenhuma decisão pendente. Sua carteira está em dia.</Text></Card> : data.queue.map((item) => <Pressable key={item.id} accessibilityRole="button" onPress={() => {
        if (item.conversation_id) return void router.push(`/(app)/conversation/${item.conversation_id}`);
        if (item.student_id) return void router.push(`/(app)/students/${item.student_id}`);
        if (item.plan_id) return void router.push('/(app)/inbox');
      }}><Card><Text style={styles.itemTitle}>{item.kind === 'message' ? '💬' : item.kind === 'review' ? '📋' : '🔴'} {item.title}</Text><Text style={styles.body}>{item.student_name ?? 'Carteira'}{item.preview ? ` · ${item.preview}` : ''}</Text><Text style={styles.action}>{item.action === 'respond' ? 'Responder →' : item.action === 'review' ? 'Revisar →' : 'Ver perfil →'}</Text></Card></Pressable>)}
      <View style={styles.actions}><PrimaryButton label="Ver alunos" onPress={() => router.push('/(app)/students')} /><PrimaryButton label="Abrir inbox" onPress={() => router.push('/(app)/inbox')} /></View>
    </> : null}
    <PrimaryButton label="Sair" onPress={() => void signOut()} />
  </ScrollView></Screen>;
}

const styles = StyleSheet.create({ content: { gap: 12, paddingBottom: 24 }, header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', paddingTop: 20 }, eyebrow: { color: '#176B5B', fontSize: 11, fontWeight: '800', letterSpacing: 1 }, title: { fontSize: 28, fontWeight: '800', color: '#17202A', marginTop: 4 }, bell: { fontSize: 24 }, counterGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 }, counter: { fontSize: 24, fontWeight: '800' }, section: { color: '#176B5B', fontSize: 12, fontWeight: '800', letterSpacing: 1, marginTop: 8 }, itemTitle: { fontSize: 16, fontWeight: '800', color: '#17202A' }, body: { color: '#344054', lineHeight: 22 }, muted: { color: '#667085' }, action: { color: '#176B5B', fontWeight: '800', marginTop: 6 }, empty: { color: '#667085', textAlign: 'center' }, error: { color: '#B42318' }, actions: { gap: 8, marginVertical: 4 } });
