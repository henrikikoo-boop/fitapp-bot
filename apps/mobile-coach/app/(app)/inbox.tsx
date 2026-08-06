import { Redirect, useRouter } from 'expo-router';
import { Pressable, ScrollView, StyleSheet, Text } from 'react-native';
import { Card, Screen, useCoachInboxQuery, useMobileAuth } from '@fitapp/mobile-core';
import { api } from '../../src/runtime';

export default function CoachInbox() {
  const { session } = useMobileAuth();
  const router = useRouter();
  const inbox = useCoachInboxQuery(api, Boolean(session));
  if (!session) return <Redirect href="/(auth)" />;
  return <Screen><ScrollView contentContainerStyle={styles.content}><Text style={styles.title}>Inbox</Text><Text style={styles.subtitle}>Mensagens agrupadas por aluno; áudio chega transcrito quando disponível.</Text>{inbox.isPending ? <Card><Text>Carregando conversas…</Text></Card> : null}{inbox.isError ? <Card><Text accessibilityRole="alert" style={styles.error}>Não foi possível carregar o inbox.</Text></Card> : null}{inbox.data?.conversations.length === 0 ? <Card><Text style={styles.empty}>Nenhuma conversa recente.</Text></Card> : null}{inbox.data?.conversations.map((conversation) => <Pressable key={conversation.conversation_id} accessibilityRole="button" onPress={() => router.push(`/(app)/conversation/${conversation.conversation_id}`)}><Card><Text style={styles.name}>{conversation.unread_count > 0 ? '🔴' : '🟢'} {conversation.student.full_name ?? 'Sem nome'} <Text style={styles.muted}>· {conversation.unread_count || 'sem'} não lidas</Text></Text><Text style={styles.channel}>{conversation.channel === 'whatsapp' ? '📲' : '✈️'} {conversation.last_message?.body ?? 'Mídia sem texto'}</Text></Card></Pressable>)}</ScrollView></Screen>;
}

const styles = StyleSheet.create({ content: { gap: 12, paddingBottom: 24 }, title: { fontSize: 28, fontWeight: '800', color: '#17202A', marginTop: 20 }, subtitle: { color: '#667085', lineHeight: 20 }, name: { fontSize: 17, fontWeight: '800', color: '#17202A' }, muted: { color: '#667085', fontWeight: '500' }, channel: { color: '#344054', marginTop: 8 }, empty: { color: '#667085', textAlign: 'center' }, error: { color: '#B42318' } });
