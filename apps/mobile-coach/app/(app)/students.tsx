import { Redirect, useRouter } from 'expo-router';
import { Pressable, ScrollView, StyleSheet, Text, TextInput } from 'react-native';
import { Card, Screen, useCoachStudentsQuery, useMobileAuth } from '@fitapp/mobile-core';
import { useState } from 'react';
import { api } from '../../src/runtime';

export default function CoachStudents() {
  const { session } = useMobileAuth();
  const router = useRouter();
  const [q, setQ] = useState('');
  const query = useCoachStudentsQuery(api, { q: q.trim() || undefined }, Boolean(session));
  if (!session) return <Redirect href="/(auth)" />;
  return <Screen><ScrollView contentContainerStyle={styles.content}><Text style={styles.title}>Alunos</Text><Text style={styles.subtitle}>Visão resumida para decidir no salão</Text><TextInput accessibilityLabel="Buscar aluno" placeholder="Buscar por nome" value={q} onChangeText={setQ} style={styles.input} />
    {query.isPending ? <Card><Text>Carregando alunos…</Text></Card> : null}
    {query.isError ? <Card><Text accessibilityRole="alert" style={styles.error}>Não foi possível carregar os alunos.</Text></Card> : null}
    {query.data?.students.length === 0 ? <Card><Text style={styles.empty}>Nenhum aluno encontrado.</Text></Card> : null}
    {query.data?.students.map((student) => <Pressable key={student.id} accessibilityRole="button" onPress={() => router.push(`/(app)/students/${student.id}`)}><Card><Text style={styles.name}>{student.risk === 'risk' ? '🔴' : student.risk === 'warning' ? '🟠' : student.risk === 'onboarding' ? '⚪' : '🟢'} {student.full_name ?? 'Sem nome'}</Text><Text style={styles.muted}>{student.risk_reason ?? 'Em dia'} · {student.adherence_pct === null ? 'sem aderência' : `${student.adherence_pct}% de aderência`}</Text><Text style={styles.muted}>Último check-in: {student.last_checkin_at ?? 'nunca'}</Text></Card></Pressable>)}
  </ScrollView></Screen>;
}

const styles = StyleSheet.create({ content: { gap: 12, paddingBottom: 24 }, title: { fontSize: 28, fontWeight: '800', color: '#17202A', marginTop: 20 }, subtitle: { color: '#667085' }, input: { minHeight: 48, borderWidth: 1, borderColor: '#D0D5DD', borderRadius: 10, paddingHorizontal: 12, color: '#17202A' }, name: { fontSize: 17, fontWeight: '800', color: '#17202A' }, muted: { color: '#667085', marginTop: 3 }, empty: { color: '#667085', textAlign: 'center' }, error: { color: '#B42318' } });
