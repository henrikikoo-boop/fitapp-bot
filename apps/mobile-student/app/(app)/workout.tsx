import { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import { Card, MobileOutbox, PrimaryButton, Screen, useMobileAuth, useTodayQuery } from '@fitapp/mobile-core';
import { api } from '../../src/runtime';

type SetDraft = { weight: string; reps: string };

export default function WorkoutScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ sessionId?: string }>();
  const { session } = useMobileAuth();
  const today = useTodayQuery(api, Boolean(session));
  const queryClient = useQueryClient();
  const outbox = useMemo(() => new MobileOutbox<Record<string, unknown>>(undefined, 'ascenda.student.workout.outbox.v1'), []);
  const [drafts, setDrafts] = useState<Record<string, SetDraft>>({});
  const [message, setMessage] = useState<string | null>(null);
  const [locallyCompleted, setLocallyCompleted] = useState(false);

  useEffect(() => {
    void outbox.drain(async (entry) => {
      if (entry.kind !== 'workout') return;
      await api.workoutOperation(entry.payload as never, { operationId: entry.operationId });
    }).then((result) => {
      if (result.sent) void queryClient.invalidateQueries({ queryKey: ['student-today'] });
      if (result.pending) setMessage('Há registros locais aguardando sincronização.');
    }).catch(() => setMessage('Sem conexão. O registro ficará na fila local.'));
  }, [outbox, queryClient]);

  if (!session) return null;
  if (today.isPending) return <Screen><Text style={styles.title}>Treino</Text><Text>Carregando sua sessão…</Text></Screen>;
  if (today.isError || !today.data || !today.data.workout) return <Screen><Text style={styles.title}>Treino</Text><Card><Text style={styles.heading}>Nenhum treino disponível</Text><Text style={styles.body}>Volte para Hoje quando seu coach publicar um plano.</Text></Card><PrimaryButton label="Voltar" onPress={() => router.replace('/(app)')} /></Screen>;

  const workout = today.data.workout;
  const active = params.sessionId ? workout.active_session?.id === params.sessionId ? workout.active_session : null : workout.active_session;

  async function start() {
    const payload = { action: 'start' as const, planId: workout.plan.id, sessionKey: workout.session.key, sessionDate: today.data!.date };
    const entry = await outbox.enqueue('workout', payload);
    try {
      const result = await api.workoutOperation(payload, { operationId: entry.operationId });
      if (result.session) {
        await outbox.drain(async (queued) => api.workoutOperation(queued.payload as never, { operationId: queued.operationId }).then(() => undefined));
        void queryClient.invalidateQueries({ queryKey: ['student-today'] });
      }
    } catch {
      setMessage('Treino preparado localmente. Conecte-se para iniciar a sessão no servidor.');
    }
  }

  async function saveSet(exerciseIndex: number, setIndex: number) {
    if (!active) return;
    const key = `${exerciseIndex}:${setIndex}`;
    const draft = drafts[key] ?? { weight: '0', reps: '0' };
    const weightKg = Number(draft.weight.replace(',', '.'));
    const reps = Number(draft.reps);
    if (!Number.isFinite(weightKg) || weightKg < 0 || !Number.isInteger(reps) || reps < 0) {
      setMessage('Informe carga e repetições válidas.');
      return;
    }
    const payload = { action: 'set' as const, sessionId: active.id, exerciseIndex, setIndex, weightKg, reps };
    await outbox.enqueue('workout', payload);
    setMessage('Série registrada neste aparelho.');
    const result = await outbox.drain(async (queued) => {
      await api.workoutOperation(queued.payload as never, { operationId: queued.operationId });
    });
    if (!result.pending) {
      setMessage('Série sincronizada.');
      void queryClient.invalidateQueries({ queryKey: ['student-today'] });
    }
  }

  async function complete() {
    if (!active) return;
    const payload = { action: 'complete' as const, sessionId: active.id };
    await outbox.enqueue('workout', payload);
    setLocallyCompleted(true);
    const result = await outbox.drain(async (queued) => {
      await api.workoutOperation(queued.payload as never, { operationId: queued.operationId });
    });
    if (result.pending) setMessage('Conclusão salva localmente; sincronizaremos quando a conexão voltar.');
    else router.replace('/(app)');
  }

  if (!active && !locallyCompleted) return <Screen><Text style={styles.title}>{workout.plan.title}</Text><Card><Text style={styles.heading}>{workout.session.focus}</Text><Text style={styles.body}>Os registros têm alvo de toque grande e ficam salvos antes da sincronização.</Text><PrimaryButton label="Iniciar treino" onPress={() => void start()} /></Card><PrimaryButton label="Voltar para Hoje" onPress={() => router.replace('/(app)')} /></Screen>;
  if (locallyCompleted || active?.status === 'completed') return <Screen><Text style={styles.title}>Treino concluído</Text><Card><Text style={styles.heading}>Mandou bem.</Text><Text style={styles.body}>Sua conclusão foi salva. Se estiver offline, ela será enviada automaticamente.</Text></Card><PrimaryButton label="Voltar para Hoje" onPress={() => router.replace('/(app)')} /></Screen>;

  return <Screen><Text style={styles.title}>{workout.plan.title}</Text><Text style={styles.progress}>{workout.session.focus} · {workout.session.exercises.length} exercícios</Text>{workout.session.exercises.map((exercise) => <Card key={exercise.index}><Text style={styles.heading}>{exercise.index + 1}. {exercise.name}</Text><Text style={styles.body}>{exercise.sets} séries × {exercise.reps}</Text>{Array.from({ length: exercise.sets }, (_, setIndex) => { const key = `${exercise.index}:${setIndex}`; const saved = active?.sets.find((set) => set.exercise_index === exercise.index && set.set_index === setIndex); return <Card key={key}><Text>Série {setIndex + 1}{saved ? ' · registrada' : ''}</Text><TextInput accessibilityLabel={`Carga ${exercise.name}, série ${setIndex + 1}`} keyboardType="decimal-pad" placeholder={saved ? String(saved.weight_kg) : 'kg'} value={drafts[key]?.weight ?? ''} onChangeText={(weight) => setDrafts((current) => ({ ...current, [key]: { ...(current[key] ?? { reps: '' }), weight } }))} style={styles.input} /><TextInput accessibilityLabel={`Repetições ${exercise.name}, série ${setIndex + 1}`} keyboardType="number-pad" placeholder={saved ? String(saved.reps) : 'reps'} value={drafts[key]?.reps ?? ''} onChangeText={(reps) => setDrafts((current) => ({ ...current, [key]: { ...(current[key] ?? { weight: '' }), reps } }))} style={styles.input} /><Pressable accessibilityRole="button" style={styles.setButton} onPress={() => void saveSet(exercise.index, setIndex)}><Text style={styles.setText}>{saved ? 'Atualizar série' : 'Concluir série'}</Text></Pressable></Card>; })}</Card>)}{message ? <Text accessibilityRole="alert" style={styles.note}>{message}</Text> : null}<PrimaryButton label="Concluir treino" onPress={() => void complete()} /><PrimaryButton label="Fechar e retomar depois" onPress={() => router.replace('/(app)')} /></Screen>;
}

const styles = StyleSheet.create({ title: { fontSize: 30, fontWeight: '800', color: '#17202A', marginTop: 24 }, progress: { color: '#667085' }, heading: { fontSize: 20, fontWeight: '700', color: '#17202A' }, body: { color: '#344054', lineHeight: 22 }, input: { minHeight: 52, borderWidth: 1, borderColor: '#D0D5DD', borderRadius: 10, paddingHorizontal: 14, color: '#17202A', marginTop: 8 }, setButton: { minHeight: 64, borderRadius: 12, backgroundColor: '#E8F3F0', justifyContent: 'center', alignItems: 'center', marginTop: 8 }, setText: { color: '#176B5B', fontWeight: '800' }, note: { color: '#667085', lineHeight: 20 } });
