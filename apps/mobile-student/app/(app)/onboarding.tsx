import { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput } from 'react-native';
import { useRouter } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import {
  Card, MobileOutbox, PrimaryButton, Screen, useMobileAuth, useOnboardingQuery,
} from '@fitapp/mobile-core';
import { api } from '../../src/runtime';

const QUESTIONS: Record<string, string> = {
  full_name: 'Como você quer ser chamado?',
  birth_date: 'Data de nascimento (AAAA-MM-DD)',
  sex: 'Sexo biológico (female, male ou other)',
  height_cm: 'Altura em centímetros',
  weight_kg: 'Peso atual em quilos',
  goal: 'Objetivo principal (fat_loss, muscle_gain, maintenance ou health)',
  activity_level: 'Nível de atividade (sedentary, light, moderate ou high)',
  training_days_per_week: 'Quantos dias por semana você treina? (0 a 7)',
  has_chronic_condition: 'Você tem alguma condição de saúde? (sim/não)',
  takes_medication: 'Usa medicamento contínuo? (sim/não)',
  food_allergies: 'Alergias alimentares (separe por vírgulas ou escreva não)',
  injuries: 'Lesões ou limitações (separe por vírgulas ou escreva não)',
  chronic_conditions: 'Quais condições de saúde? (separe por vírgulas ou escreva não)',
  medications: 'Quais medicamentos? (separe por vírgulas ou escreva não)',
  dietary_restrictions: 'Restrições alimentares (separe por vírgulas ou escreva não)',
  is_pregnant_or_breastfeeding: 'Está gestante ou amamentando? (sim/não)',
  has_eating_disorder_history: 'Existe histórico de transtorno alimentar? (sim/não)',
};
const QUESTION_ORDER = ['full_name', 'birth_date', 'sex', 'height_cm', 'weight_kg', 'goal', 'activity_level', 'training_days_per_week', 'has_chronic_condition', 'chronic_conditions', 'takes_medication', 'medications', 'food_allergies', 'dietary_restrictions', 'injuries', 'is_pregnant_or_breastfeeding', 'has_eating_disorder_history'];
const REQUIRED = ['terms', 'health_disclaimer', 'privacy', 'data_processing'] as const;

function answerValue(key: string, raw: string): unknown {
  if (['height_cm', 'weight_kg', 'training_days_per_week'].includes(key)) return Number(raw.replace(',', '.'));
  if (['has_chronic_condition', 'takes_medication'].includes(key)) return ['sim', 's', 'yes'].includes(raw.trim().toLowerCase());
  if (['is_pregnant_or_breastfeeding', 'has_eating_disorder_history'].includes(key)) return ['sim', 's', 'yes'].includes(raw.trim().toLowerCase());
  if (['food_allergies', 'injuries'].includes(key)) return raw.trim().toLowerCase() === 'não' || raw.trim().toLowerCase() === 'nao' ? [] : raw.split(',').map((value) => value.trim()).filter(Boolean);
  return raw.trim();
}

export default function OnboardingScreen() {
  const router = useRouter();
  const { session } = useMobileAuth();
  const queryClient = useQueryClient();
  const query = useOnboardingQuery(api, Boolean(session));
  const outbox = useMemo(() => new MobileOutbox<Record<string, unknown>>(
    undefined,
    'ascenda.student.anamnesis.outbox.v1',
  ), []);
  const [answers, setAnswers] = useState<Record<string, unknown>>({});
  const [consents, setConsents] = useState<Record<string, boolean>>({});
  const [value, setValue] = useState('');
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    if (query.data?.anamnesis?.answers) setAnswers(query.data.anamnesis.answers);
  }, [query.data?.anamnesis?.id]);

  if (!session) return null;
  if (query.isPending) return <Screen><Text style={styles.title}>Preparando seu Ascenda…</Text><Text>Carregando seu progresso.</Text></Screen>;
  if (query.isError || !query.data) return <Screen><Text style={styles.title}>Não foi possível carregar</Text><Text accessibilityRole="alert" style={styles.error}>Confira sua conexão. Seu progresso salvo no servidor não foi alterado.</Text><PrimaryButton label="Tentar novamente" onPress={() => void query.refetch()} /></Screen>;

  const student = query.data.student;
  const requiredReady = Boolean(student.terms_accepted_at && student.health_disclaimer_ack_at && student.privacy_consent_at && student.data_processing_consent_at);
  const next = QUESTION_ORDER.find((key) => !(key in answers));

  async function acceptConsents() {
    setMessage(null);
    const input = Object.fromEntries(Object.entries(consents).filter(([, accepted]) => accepted).map(([key]) => [key, true]));
    try {
      await api.saveConsents(input as never);
      await queryClient.invalidateQueries({ queryKey: ['student-onboarding'] });
    } catch {
      setMessage('Sem conexão. Os consentimentos precisam ser confirmados online para sua segurança.');
    }
  }

  async function saveAnswer() {
    if (!next || !value.trim()) return;
    const nextAnswers = { ...answers, [next]: answerValue(next, value) };
    setAnswers(nextAnswers);
    setValue('');
    const entry = await outbox.enqueue('anamnesis', { answers: nextAnswers, completed: false });
    const result = await outbox.drain(async (queued) => {
      await api.saveAnamnesis(queued.payload as { answers: Record<string, unknown>; completed?: boolean }, { operationId: queued.operationId });
    });
    setMessage(result.pending ? 'Salvo neste aparelho. Sincronizaremos quando a conexão voltar.' : 'Progresso salvo.');
    if (!result.pending) await queryClient.invalidateQueries({ queryKey: ['student-onboarding'] });
  }

  async function finish() {
    const entry = await outbox.enqueue('anamnesis', { answers, completed: true });
    const result = await outbox.drain(async (queued) => {
      await api.saveAnamnesis(queued.payload as { answers: Record<string, unknown>; completed?: boolean }, { operationId: queued.operationId });
    });
    if (result.pending) setMessage('Anamnese completa neste aparelho; falta sincronizar com a Ascenda.');
    else router.replace('/(app)');
  }

  return <Screen><Text style={styles.title}>Vamos preparar seu plano</Text><Text style={styles.progress}>Seu progresso fica salvo e pode ser retomado.</Text>
    {!requiredReady ? <Card><Text style={styles.heading}>Consentimentos</Text><Text style={styles.body}>Leia e escolha separadamente. Você pode deixar comunicações desmarcado.</Text>
      {(['terms', 'health_disclaimer', 'privacy', 'data_processing', 'communications'] as const).map((key) => <Pressable key={key} accessibilityRole="checkbox" accessibilityState={{ checked: Boolean(consents[key]) }} onPress={() => setConsents((current) => ({ ...current, [key]: !current[key] }))} style={styles.check}><Text style={styles.checkMark}>{consents[key] ? '☑' : '☐'}</Text><Text>{key === 'terms' ? 'Aceito os termos de uso.' : key === 'health_disclaimer' ? 'Entendo o aviso de saúde e que isto não substitui profissional.' : key === 'privacy' ? 'Aceito a política de privacidade.' : key === 'data_processing' ? 'Aceito o tratamento dos meus dados para executar o plano.' : 'Aceito receber comunicações do coach.'}</Text></Pressable>)}
      <PrimaryButton label="Salvar consentimentos" onPress={() => void acceptConsents()} disabled={!REQUIRED.every((key) => consents[key])} />
    </Card> : next ? <Card><Text style={styles.heading}>{QUESTIONS[next] ?? 'Conte um pouco sobre você'}</Text><TextInput accessibilityLabel={QUESTIONS[next]} value={value} onChangeText={setValue} style={styles.input} autoCapitalize="none" /><PrimaryButton label="Salvar e continuar" onPress={() => void saveAnswer()} disabled={!value.trim()} /></Card> : <Card><Text style={styles.heading}>Tudo pronto</Text><Text style={styles.body}>Sua anamnese foi preenchida. Agora podemos mostrar o que o coach preparou.</Text><PrimaryButton label="Concluir onboarding" onPress={() => void finish()} /></Card>}
    {message ? <Text accessibilityRole="alert" style={styles.note}>{message}</Text> : null}<PrimaryButton label="Voltar para Hoje" onPress={() => router.replace('/(app)')} /></Screen>;
}

const styles = StyleSheet.create({ title: { fontSize: 30, fontWeight: '800', color: '#17202A', marginTop: 32 }, progress: { color: '#667085' }, heading: { fontSize: 20, fontWeight: '700', color: '#17202A' }, body: { color: '#344054', lineHeight: 22 }, input: { minHeight: 56, borderWidth: 1, borderColor: '#D0D5DD', borderRadius: 10, paddingHorizontal: 16, color: '#17202A' }, check: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 12 }, checkMark: { fontSize: 26, color: '#176B5B' }, error: { color: '#B42318' }, note: { color: '#667085', lineHeight: 20 } });
