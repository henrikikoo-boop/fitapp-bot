import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import { ScrollView, StyleSheet, Text } from 'react-native';
import { useState } from 'react';
import { Card, PrimaryButton, Screen, useCoachStudentsQuery, useMobileAuth } from '@fitapp/mobile-core';
import { api } from '../../../src/runtime';

export default function CoachStudentSummary() {
  const { session } = useMobileAuth();
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const query = useCoachStudentsQuery(api, {}, Boolean(session));
  if (!session) return <Redirect href="/(auth)" />;
  const student = query.data?.students.find((item) => item.id === id);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState<'diet' | 'workout' | null>(null);
  async function generate(kind: 'diet' | 'workout') {
    setBusy(kind);
    setMessage(null);
    try {
      await api.generateAiPlan(id!, kind);
      setMessage('Rascunho enviado para a revisão profissional.');
    } catch (error) {
      setMessage((error as Error).message || 'Não foi possível gerar agora.');
    } finally { setBusy(null); }
  }
  return <Screen><ScrollView contentContainerStyle={styles.content}><PrimaryButton label="← Alunos" onPress={() => router.back()} />
    {query.isPending ? <Card><Text>Carregando perfil…</Text></Card> : null}
    {query.isError ? <Card><Text accessibilityRole="alert" style={styles.error}>Não foi possível carregar este perfil.</Text></Card> : null}
    {!query.isPending && !student ? <Card><Text style={styles.empty}>Aluno não encontrado ou sem consentimento profissional ativo.</Text></Card> : null}
    {student ? <><Text style={styles.title}>{student.full_name ?? 'Sem nome'}</Text><Text style={styles.subtitle}>Perfil resumido · consentimento profissional ativo</Text><Card><Text style={styles.label}>Prioridade</Text><Text style={styles.value}>{student.risk === 'risk' ? '🔴 Em risco' : student.risk === 'warning' ? '🟠 Atenção' : student.risk === 'onboarding' ? '⚪ Onboarding' : '🟢 Em dia'}</Text><Text style={styles.muted}>{student.risk_reason ?? 'Nenhum alerta explícito'}</Text></Card><Card><Text style={styles.label}>Adesão</Text><Text style={styles.value}>{student.adherence_pct === null ? '—' : `${student.adherence_pct}%`}</Text><Text style={styles.muted}>Último check-in: {student.last_checkin_at ?? 'nunca'}</Text><Text style={styles.muted}>Plano: {student.active_plan_status ?? 'não informado'}</Text></Card><Card><Text style={styles.label}>IA assistida</Text><Text style={styles.muted}>Gera um rascunho; nada é publicado sem sua revisão.</Text><PrimaryButton label={busy === 'diet' ? 'Gerando dieta…' : 'Gerar dieta por IA'} disabled={Boolean(busy)} onPress={() => void generate('diet')} /><PrimaryButton label={busy === 'workout' ? 'Gerando treino…' : 'Gerar treino por IA'} disabled={Boolean(busy)} onPress={() => void generate('workout')} />{message ? <Text accessibilityRole="alert" style={styles.muted}>{message}</Text> : null}</Card><PrimaryButton label="Abrir fila de revisão" onPress={() => router.push('/(app)/review')} /><PrimaryButton label="Abrir inbox" onPress={() => router.push('/(app)/inbox')} /></> : null}
  </ScrollView></Screen>;
}

const styles = StyleSheet.create({ content: { gap: 12, paddingBottom: 24 }, title: { fontSize: 28, fontWeight: '800', color: '#17202A' }, subtitle: { color: '#667085' }, label: { color: '#667085', fontSize: 12, fontWeight: '800', textTransform: 'uppercase' }, value: { color: '#17202A', fontSize: 22, fontWeight: '800', marginTop: 5 }, muted: { color: '#667085', marginTop: 4 }, empty: { color: '#667085', textAlign: 'center' }, error: { color: '#B42318' } });
