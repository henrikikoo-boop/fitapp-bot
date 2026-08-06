import { useEffect, useMemo, useState } from 'react';
import { Image, ScrollView, StyleSheet, Text, TextInput } from 'react-native';
import { useRouter } from 'expo-router';
import { Card, MobileOutbox, PrimaryButton, Screen, useProgressPhotosQuery, useStudentTrackingQuery } from '@fitapp/mobile-core';
import { api } from '../../src/runtime';

const today = () => new Date().toISOString().slice(0, 10);

export default function ProgressScreen() {
  const router = useRouter();
  const tracking = useStudentTrackingQuery(api);
  const photos = useProgressPhotosQuery(api);
  const outbox = useMemo(() => new MobileOutbox<Record<string, unknown>>(undefined, 'ascenda.student.tracking.outbox.v1'), []);
  const [weight, setWeight] = useState('');
  const [waist, setWaist] = useState('');
  const [notes, setNotes] = useState('');
  const [note, setNote] = useState<string | null>(null);

  async function flush() {
    const result = await outbox.drain(async (entry) => {
      if (entry.kind === 'checkin') await api.studentCheckIn(entry.payload as never, { operationId: entry.operationId });
      else if (entry.kind === 'measurement') await api.recordStudentMeasurement(entry.payload as never, { operationId: entry.operationId });
    });
    if (result.pending) setNote('Sem conexão: o registro está salvo na fila segura e será reenviado automaticamente.');
    else if (result.sent) { setNote('Registro sincronizado.'); await tracking.refetch(); }
  }

  useEffect(() => { void flush().catch(() => setNote('Sem conexão: a sincronização será retomada automaticamente.')); }, [outbox]);

  async function saveCheckin() {
    const payload = { referenceDate: today(), kind: 'weekly' as const, weightKg: weight ? Number(weight.replace(',', '.')) : null, notes: notes.trim() || null };
    await outbox.enqueue('checkin', payload);
    await flush();
  }

  async function saveMeasurement() {
    const payload = { measuredAt: new Date().toISOString(), weightKg: weight ? Number(weight.replace(',', '.')) : null, waistCm: waist ? Number(waist.replace(',', '.')) : null, notes: notes.trim() || null };
    await outbox.enqueue('measurement', payload);
    await flush();
  }

  if (tracking.isPending) return <Screen><Text style={styles.title}>Evolução</Text><Text>Carregando seu histórico…</Text></Screen>;
  if (tracking.isError || !tracking.data) return <Screen><Text style={styles.title}>Evolução</Text><Card><Text style={styles.heading}>Histórico indisponível</Text><Text style={styles.body}>Você pode continuar registrando offline; tente sincronizar novamente depois.</Text><PrimaryButton label="Tentar novamente" onPress={() => void tracking.refetch()} /></Card></Screen>;

  const measurements = tracking.data.measurements.filter((item) => item.weight_kg !== null).slice(0, 12).reverse();
  const max = Math.max(...measurements.map((item) => Number(item.weight_kg)), 1);
  return <Screen><ScrollView contentContainerStyle={styles.content}>
    <Text style={styles.title}>Check-in e evolução</Text>
    <Text style={styles.body}>Seu histórico é privado e o servidor mantém a fonte oficial.</Text>
    <Card><Text style={styles.heading}>Resumo</Text><Text style={styles.metric}>{tracking.data.summary.latest_weight_kg ?? '—'} kg</Text><Text style={styles.body}>{tracking.data.summary.weight_delta_kg === null ? 'Ainda não há variação suficiente.' : `${tracking.data.summary.weight_delta_kg > 0 ? '+' : ''}${tracking.data.summary.weight_delta_kg} kg no período`}</Text>{measurements.length ? <>{measurements.map((item) => <Text key={item.id} style={styles.body}>{item.measured_at.slice(0, 10)} · {item.weight_kg} kg</Text>)}<Text style={styles.chartLabel}>Tendência de peso</Text>{measurements.map((item) => <Text key={`bar-${item.id}`} style={styles.bar}>{'▰'.repeat(Math.max(1, Math.round((Number(item.weight_kg) / max) * 18)))}</Text>)}</> : <Text style={styles.body}>Sem medições ainda. Seu primeiro registro aparecerá aqui.</Text>}</Card>
    <Card><Text style={styles.heading}>Check-in semanal</Text><TextInput accessibilityLabel="Peso em quilogramas" keyboardType="decimal-pad" placeholder="Peso (kg)" value={weight} onChangeText={setWeight} style={styles.input} /><TextInput accessibilityLabel="Cintura em centímetros" keyboardType="decimal-pad" placeholder="Cintura (cm), opcional" value={waist} onChangeText={setWaist} style={styles.input} /><TextInput accessibilityLabel="Notas do check-in" placeholder="Como foi sua semana?" value={notes} onChangeText={setNotes} multiline style={[styles.input, styles.multiline]} /><PrimaryButton label="Salvar check-in" onPress={() => void saveCheckin().catch(() => setNote('Registro mantido na fila offline.'))} /><PrimaryButton label="Salvar medidas" onPress={() => void saveMeasurement().catch(() => setNote('Medição mantida na fila offline.'))} /></Card>
    <Card><Text style={styles.heading}>Fotos de progresso</Text><Text style={styles.body}>As URLs são temporárias e só aparecem após consentimento específico.</Text>{photos.isPending ? <Text>Carregando fotos…</Text> : photos.isError ? <Text style={styles.body}>Fotos indisponíveis offline.</Text> : photos.data?.photos.length ? photos.data.photos.map((photo) => <Card key={photo.id}>{photo.url ? <Image accessibilityLabel={`Foto de progresso de ${photo.captured_on}`} source={{ uri: photo.url }} style={styles.photo} /> : null}<Text style={styles.body}>{photo.captured_on}</Text><PrimaryButton label="Excluir foto" onPress={() => void api.deleteProgressPhoto(photo.id).then(() => photos.refetch())} /></Card>) : <Text style={styles.body}>Nenhuma foto registrada.</Text>}</Card>
    {note ? <Text accessibilityRole="alert" style={styles.note}>{note}</Text> : null}<PrimaryButton label="Voltar" onPress={() => router.back()} />
  </ScrollView></Screen>;
}

const styles = StyleSheet.create({
  content: { gap: 12, paddingBottom: 24 }, title: { fontSize: 32, fontWeight: '800', color: '#17202A' }, heading: { fontSize: 20, fontWeight: '700', color: '#17202A' }, body: { color: '#344054', lineHeight: 21 }, metric: { fontSize: 34, fontWeight: '800', color: '#176B5B' }, chartLabel: { marginTop: 12, fontWeight: '700', color: '#667085' }, bar: { color: '#176B5B', letterSpacing: 1 }, input: { minHeight: 48, borderWidth: 1, borderColor: '#D0D5DD', borderRadius: 10, padding: 12, backgroundColor: '#FFF' }, multiline: { minHeight: 80, textAlignVertical: 'top' }, note: { color: '#176B5B', fontWeight: '700' }, photo: { width: '100%', height: 220, borderRadius: 12, backgroundColor: '#EAECF0' },
});
