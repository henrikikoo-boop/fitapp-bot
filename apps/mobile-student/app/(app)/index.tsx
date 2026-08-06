import { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text } from 'react-native';
import { Redirect, useRouter } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import {
  Card, MobileOutbox, PrimaryButton, Screen, useMobileAuth, useOnboardingQuery, useTodayQuery,
} from '@fitapp/mobile-core';
import { api } from '../../src/runtime';

export default function StudentHome() {
  const router = useRouter();
  const { session, signOut } = useMobileAuth();
  const onboarding = useOnboardingQuery(api, Boolean(session));
  const today = useTodayQuery(api, Boolean(session) && Boolean(onboarding.data));
  const queryClient = useQueryClient();
  const outbox = useMemo(() => new MobileOutbox<Record<string, unknown>>(undefined, 'ascenda.student.workout.outbox.v1'), []);
  const [syncNote, setSyncNote] = useState<string | null>(null);

  useEffect(() => {
    if (!session) return;
    void outbox.drain(async (entry) => {
      if (entry.kind === 'workout') await api.workoutOperation(entry.payload as never, { operationId: entry.operationId });
      else if (entry.kind === 'checkin') await api.studentCheckIn(entry.payload as never, { operationId: entry.operationId });
      else if (entry.kind === 'measurement') await api.recordStudentMeasurement(entry.payload as never, { operationId: entry.operationId });
    }).then((result) => {
      if (result.pending) setSyncNote('Há registros aguardando conexão. Eles serão reenviados automaticamente.');
      if (result.sent) void queryClient.invalidateQueries({ queryKey: ['student-today'] });
    }).catch(() => setSyncNote('A sincronização será retomada quando a conexão voltar.'));
  }, [outbox, queryClient, session]);

  if (!session) return <Redirect href="/(auth)" />;
  if (onboarding.isPending) return <Screen><Text style={styles.title}>Ascenda</Text><Text>Carregando seu espaço…</Text></Screen>;
  if (onboarding.isError || !onboarding.data) return <Screen><Text style={styles.title}>Ascenda</Text><Card><Text style={styles.heading}>Não foi possível carregar Hoje</Text><Text style={styles.body}>Você pode tentar novamente sem perder dados locais.</Text><PrimaryButton label="Tentar novamente" onPress={() => void onboarding.refetch()} /></Card><PrimaryButton label="Sair" onPress={() => void signOut()} /></Screen>;
  const student = onboarding.data.student;
  const requiredConsents = student.terms_accepted_at && student.health_disclaimer_ack_at && student.privacy_consent_at && student.data_processing_consent_at;
  if (!requiredConsents || student.status === 'pending_anamnesis') return <Redirect href="/(app)/onboarding" />;
  if (today.isPending) return <Screen><Text style={styles.title}>Hoje</Text><Text>Buscando seu plano…</Text></Screen>;
  if (today.isError || !today.data) return <Screen><Text style={styles.title}>Hoje</Text><Card><Text style={styles.heading}>Estamos sem conexão</Text><Text style={styles.body}>O servidor não respondeu. Registros já feitos continuam protegidos no aparelho.</Text><PrimaryButton label="Tentar novamente" onPress={() => void today.refetch()} /></Card></Screen>;

  const workout = today.data.workout;
  return <Screen><Text style={styles.title}>Hoje</Text><Text style={styles.greeting}>Olá{student.full_name ? `, ${student.full_name.split(' ')[0]}` : ''}.</Text>
    {workout ? <Card><Text style={styles.eyebrow}>TREINO DO DIA</Text><Text style={styles.heading}>{workout.plan.title}</Text><Text style={styles.body}>{workout.session.focus} · {workout.session.exercises.length} exercícios</Text><Text style={styles.body}>{workout.session.exercises.slice(0, 3).map((exercise) => exercise.name).join(' · ')}</Text>{workout.active_session?.status === 'completed' ? <Text style={styles.done}>✓ Treino concluído</Text> : <PrimaryButton label={workout.active_session ? 'Retomar treino' : 'Iniciar treino'} onPress={() => router.push({ pathname: '/(app)/workout', params: workout.active_session ? { sessionId: workout.active_session.id } : {} })} />}</Card> : <Card><Text style={styles.heading}>Nenhum treino para hoje</Text><Text style={styles.body}>Seu coach ainda não publicou um plano para este dia.</Text></Card>}
    <Card><Text style={styles.heading}>Meu acompanhamento</Text><PrimaryButton label="Plano alimentar" onPress={() => router.push('/(app)/nutrition')} /><PrimaryButton label="Check-in e evolução" onPress={() => router.push('/(app)/progress')} /><PrimaryButton label="Privacidade e consentimentos" onPress={() => router.push('/(app)/privacy')} /></Card>
    {syncNote ? <Text accessibilityRole="alert" style={styles.note}>{syncNote}</Text> : null}<Pressable accessibilityRole="button" onPress={() => router.push('/(app)/onboarding')} style={styles.secondary}><Text>Ver meu onboarding</Text></Pressable><PrimaryButton label="Sair" onPress={() => void signOut()} /></Screen>;
}

const styles = StyleSheet.create({ title: { fontSize: 36, fontWeight: '800', color: '#17202A', marginTop: 32 }, greeting: { fontSize: 18, color: '#344054' }, eyebrow: { fontSize: 12, fontWeight: '800', letterSpacing: 1, color: '#176B5B' }, heading: { fontSize: 22, fontWeight: '700', color: '#17202A' }, body: { color: '#344054', lineHeight: 22 }, done: { color: '#176B5B', fontSize: 18, fontWeight: '700' }, note: { color: '#667085', lineHeight: 20 }, secondary: { minHeight: 48, justifyContent: 'center', alignItems: 'center' } });
