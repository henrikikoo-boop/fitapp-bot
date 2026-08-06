import { useState } from 'react';
import { Alert, ScrollView, StyleSheet, Switch, Text } from 'react-native';
import { useRouter } from 'expo-router';
import { Card, PrimaryButton, Screen, useMobileAuth, usePrivacyQuery } from '@fitapp/mobile-core';
import { api } from '../../src/runtime';

const labels: Array<[keyof Awaited<ReturnType<typeof api.getPrivacy>>['consents'], string]> = [
  ['privacy', 'Política de privacidade'],
  ['data_processing', 'Tratamento de dados de saúde'],
  ['communications', 'Comunicações'],
  ['progress_photos', 'Armazenamento de fotos de progresso'],
  ['professional_sharing', 'Compartilhamento com meu profissional'],
];

export default function PrivacyScreen() {
  const router = useRouter();
  const { signOut } = useMobileAuth();
  const privacy = usePrivacyQuery(api);
  const [note, setNote] = useState<string | null>(null);

  async function changeConsent(kind: keyof Awaited<ReturnType<typeof api.getPrivacy>>['consents'], value: boolean) {
    try { await api.updatePrivacyConsents({ [kind]: value }); setNote('Consentimento atualizado.'); await privacy.refetch(); }
    catch { setNote('Não foi possível atualizar o consentimento agora.'); }
  }

  async function requestExport() {
    try { const result = await api.requestDataExport(); setNote(`Exportação solicitada: ${result.status}.`); await privacy.refetch(); }
    catch { setNote('Não foi possível solicitar a exportação.'); }
  }

  function deleteAccount() {
    Alert.alert('Excluir conta', 'Essa ação remove seus dados do produto e não pode ser desfeita.', [
      { text: 'Cancelar', style: 'cancel' },
      { text: 'Excluir', style: 'destructive', onPress: () => void api.deleteStudentAccount().then(() => signOut()).catch(() => setNote('Não foi possível concluir a exclusão agora.')) },
    ]);
  }

  if (privacy.isPending) return <Screen><Text style={styles.title}>Privacidade</Text><Text>Carregando seus consentimentos…</Text></Screen>;
  if (privacy.isError || !privacy.data) return <Screen><Text style={styles.title}>Privacidade</Text><Card><Text style={styles.heading}>Privacidade indisponível offline</Text><Text style={styles.body}>Para alterar consentimentos, conecte-se novamente.</Text><PrimaryButton label="Tentar novamente" onPress={() => void privacy.refetch()} /></Card></Screen>;

  return <Screen><ScrollView contentContainerStyle={styles.content}>
    <Text style={styles.title}>Privacidade</Text><Text style={styles.body}>Você controla cada finalidade separadamente. Revogar compartilhamento interrompe o acesso do profissional.</Text>
    <Card>{labels.map(([kind, label]) => <Card key={kind}><Text style={styles.heading}>{label}</Text><Switch accessibilityLabel={label} value={privacy.data!.consents[kind]} onValueChange={(value) => void changeConsent(kind, value)} /></Card>)}</Card>
    <Card><Text style={styles.heading}>Exportar meus dados</Text><Text style={styles.body}>A solicitação entra em uma fila auditável. O arquivo não é gerado no aparelho.</Text><PrimaryButton label="Solicitar exportação" onPress={() => void requestExport()} />{privacy.data.export_requests.length ? privacy.data.export_requests.map((item) => <Text key={item.id} style={styles.body}>{item.created_at.slice(0, 10)} · {item.status}</Text>) : <Text style={styles.body}>Nenhuma solicitação anterior.</Text>}</Card>
    <Card><Text style={styles.heading}>Excluir conta</Text><Text style={styles.body}>A exclusão é idempotente: repetir a solicitação não recria nem duplica dados.</Text><PrimaryButton label="Excluir minha conta" onPress={deleteAccount} /></Card>
    {note ? <Text accessibilityRole="alert" style={styles.note}>{note}</Text> : null}<PrimaryButton label="Voltar" onPress={() => router.back()} />
  </ScrollView></Screen>;
}

const styles = StyleSheet.create({ content: { gap: 12, paddingBottom: 24 }, title: { fontSize: 32, fontWeight: '800', color: '#17202A' }, heading: { fontSize: 18, fontWeight: '700', color: '#17202A' }, body: { color: '#344054', lineHeight: 21 }, note: { color: '#176B5B', fontWeight: '700' } });
