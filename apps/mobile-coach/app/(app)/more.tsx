import { Redirect } from 'expo-router';
import { ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { Card, PrimaryButton, Screen, useCoachNotificationPreferencesMutation, useCoachNotificationPreferencesQuery, useMobileAuth } from '@fitapp/mobile-core';
import { api } from '../../src/runtime';

export default function CoachMore() {
  const { session } = useMobileAuth();
  const preferences = useCoachNotificationPreferencesQuery(api, Boolean(session));
  const mutation = useCoachNotificationPreferencesMutation(api);
  if (!session) return <Redirect href="/(auth)" />;
  const data = preferences.data;
  const change = (key: 'enabled' | 'push_messages' | 'push_urgent' | 'push_ai_badge' | 'push_risk_digest' | 'push_agenda' | 'push_daily_summary', value: boolean) => mutation.mutate({ [key]: value });
  return <Screen><ScrollView contentContainerStyle={styles.content}><Text style={styles.title}>Mais</Text><Text style={styles.subtitle}>Notificações com horário comercial e agrupamento seguro.</Text>{preferences.isPending ? <Card><Text>Carregando preferências…</Text></Card> : null}{preferences.isError ? <Card><Text accessibilityRole="alert" style={styles.error}>Preferências indisponíveis.</Text></Card> : null}{data ? <><Card><Text style={styles.heading}>Notificações</Text>{[['enabled', 'Receber notificações'], ['push_messages', 'Mensagens agrupadas'], ['push_urgent', 'Alertas urgentes'], ['push_ai_badge', 'Badge de revisão'], ['push_risk_digest', 'Digest de risco'], ['push_agenda', 'Compromissos'], ['push_daily_summary', 'Resumo do dia']].map(([key, label]) => <View key={key} style={styles.row}><Text style={styles.rowLabel}>{label}</Text><Switch value={Boolean(data[key as keyof typeof data])} onValueChange={(value) => change(key as Parameters<typeof change>[0], value)} /></View>)}</Card><Card><Text style={styles.heading}>Horário comercial</Text><Text style={styles.body}>{data.business_hours_start}–{data.business_hours_end} · {data.timezone}</Text><Text style={styles.muted}>Fora desse horário, o serviço deve silenciar pushes.</Text><PrimaryButton label="Modo aula · silenciar por 1h" onPress={() => void api.setCoachClassMode(60).then(() => void preferences.refetch())} /></Card><Card><Text style={styles.heading}>Política de privacidade</Text><Text style={styles.body}>Push nunca inclui conteúdo clínico. Mensagens são agrupadas por até {data.grouping_window_minutes} minutos.</Text></Card></> : null}</ScrollView></Screen>;
}

const styles = StyleSheet.create({ content: { gap: 12, paddingBottom: 24 }, title: { fontSize: 28, fontWeight: '800', color: '#17202A', marginTop: 20 }, subtitle: { color: '#667085', lineHeight: 20 }, heading: { color: '#17202A', fontSize: 17, fontWeight: '800' }, row: { minHeight: 48, paddingVertical: 10, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }, rowLabel: { color: '#344054' }, body: { color: '#344054', lineHeight: 22 }, muted: { color: '#667085', marginTop: 6 }, error: { color: '#B42318' } });
