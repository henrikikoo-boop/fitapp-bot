import { Redirect, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text } from 'react-native';
import { Card, PrimaryButton, Screen, useMobileAuth } from '@fitapp/mobile-core';
import { api } from '../../src/runtime';

type Review = {
  plan_id: string;
  student_id: string;
  student_name: string | null;
  kind: 'diet' | 'workout';
  title: string;
  created_at: string;
  guardrail_flags: string[];
  review_diff?: { changed: boolean; changed_fields: string[]; summary: string } | null;
};

export default function CoachReviewScreen() {
  const { session } = useMobileAuth();
  const router = useRouter();
  const [reviews, setReviews] = useState<Review[] | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  async function load() {
    try { setReviews((await api.listCoachReviews()).reviews as Review[]); }
    catch { setMessage('Não foi possível carregar a fila de revisão.'); }
  }
  useEffect(() => { if (session) void load(); }, [session]);

  async function decide(planId: string, status: 'approved' | 'rejected') {
    setBusy(planId);
    setMessage(null);
    try { await api.updateCoachReview(planId, { status }); await load(); }
    catch (error) { setMessage((error as Error).message || 'Não foi possível salvar a decisão.'); }
    finally { setBusy(null); }
  }

  if (!session) return <Redirect href="/(auth)" />;
  return <Screen><ScrollView contentContainerStyle={styles.content}><PrimaryButton label="← Aluno" onPress={() => router.back()} /><Text style={styles.title}>Revisão C2</Text><Text style={styles.subtitle}>Resumo do diff e alertas; aprovar publica para o aluno vinculado.</Text>{message ? <Text accessibilityRole="alert" style={styles.error}>{message}</Text> : null}{reviews?.length === 0 ? <Card><Text style={styles.body}>Nenhum rascunho pendente.</Text></Card> : null}{reviews?.map((review) => <Card key={review.plan_id}><Text style={styles.heading}>{review.kind === 'diet' ? 'Dieta' : 'Treino'} · {review.student_name ?? 'Aluno'}</Text><Text style={styles.body}>{review.title}</Text>{review.review_diff?.changed ? <Text style={styles.muted}>Diff: {review.review_diff.summary} · {review.review_diff.changed_fields.join(', ')}</Text> : <Text style={styles.muted}>Sem edição desde a geração.</Text>}{review.guardrail_flags.length ? <Text style={styles.warn}>Alertas: {review.guardrail_flags.join(' · ')}</Text> : null}<PrimaryButton label="Aprovar e publicar" disabled={busy === review.plan_id} onPress={() => void decide(review.plan_id, 'approved')} /><PrimaryButton label="Rejeitar" disabled={busy === review.plan_id} onPress={() => void decide(review.plan_id, 'rejected')} /></Card>)}</ScrollView></Screen>;
}

const styles = StyleSheet.create({ content: { gap: 12, paddingBottom: 24 }, title: { fontSize: 30, fontWeight: '800', color: '#17202A' }, subtitle: { color: '#667085', lineHeight: 20 }, heading: { color: '#17202A', fontSize: 18, fontWeight: '800' }, body: { color: '#344054', lineHeight: 22, marginTop: 5 }, muted: { color: '#667085', marginTop: 6 }, warn: { color: '#B54708', marginTop: 8 }, error: { color: '#B42318' } });

