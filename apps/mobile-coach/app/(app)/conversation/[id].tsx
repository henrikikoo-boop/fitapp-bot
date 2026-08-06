import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { ScrollView, StyleSheet, Text, TextInput } from 'react-native';
import { Card, PrimaryButton, Screen, useCoachConversationQuery, useCoachReplyMutation, useMobileAuth } from '@fitapp/mobile-core';
import { api } from '../../../src/runtime';

export default function CoachConversation() {
  const { session } = useMobileAuth();
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const [body, setBody] = useState('');
  const conversation = useCoachConversationQuery(api, id ?? null, Boolean(session));
  const reply = useCoachReplyMutation(api, id ?? '', () => setBody(''));
  if (!session) return <Redirect href="/(auth)" />;
  return <Screen><ScrollView contentContainerStyle={styles.content}><PrimaryButton label="← Inbox" onPress={() => router.back()} />{conversation.isPending ? <Card><Text>Carregando conversa…</Text></Card> : null}{conversation.isError ? <Card><Text accessibilityRole="alert" style={styles.error}>Conversa indisponível.</Text></Card> : null}{conversation.data ? <><Text style={styles.title}>{conversation.data.student.full_name ?? 'Aluno'}</Text><Text style={styles.subtitle}>Detalhe contextual · {conversation.data.channel}</Text>{conversation.data.messages.map((message) => <Card key={message.id}><Text style={message.direction === 'in' ? styles.inbound : styles.outbound}>{message.direction === 'in' ? 'Aluno' : 'Você'} · {new Date(message.created_at).toLocaleString('pt-BR')}</Text><Text style={styles.message}>{message.body ?? 'Mídia sem texto'}</Text></Card>)}<TextInput accessibilityLabel="Mensagem" placeholder="Escreva uma resposta" multiline value={body} onChangeText={setBody} style={styles.input} /><PrimaryButton label={reply.isPending ? 'Enviando…' : 'Responder'} disabled={!body.trim() || reply.isPending} onPress={() => void reply.mutateAsync({ body: body.trim() })} /></> : null}</ScrollView></Screen>;
}

const styles = StyleSheet.create({ content: { gap: 12, paddingBottom: 24 }, title: { fontSize: 28, fontWeight: '800', color: '#17202A' }, subtitle: { color: '#667085' }, inbound: { color: '#176B5B', fontWeight: '800' }, outbound: { color: '#667085', fontWeight: '800' }, message: { color: '#17202A', fontSize: 16, marginTop: 6, lineHeight: 23 }, input: { minHeight: 100, borderWidth: 1, borderColor: '#D0D5DD', borderRadius: 10, padding: 12, color: '#17202A', textAlignVertical: 'top' }, error: { color: '#B42318' } });
