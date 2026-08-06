import { useState } from 'react';
import { ScrollView, StyleSheet, Text, TextInput } from 'react-native';
import { useRouter } from 'expo-router';
import { Card, PrimaryButton, Screen, useNutritionQuery } from '@fitapp/mobile-core';
import { api } from '../../src/runtime';

type Meal = { name: string; time?: string; items?: Array<{ food?: string; qty?: number; unit?: string }>; notes?: string };

export default function NutritionScreen() {
  const router = useRouter();
  const nutrition = useNutritionQuery(api);
  const [water, setWater] = useState('');
  const [meal, setMeal] = useState('');
  const [description, setDescription] = useState('');
  const [note, setNote] = useState<string | null>(null);
  const date = nutrition.data?.date ?? new Date().toISOString().slice(0, 10);

  async function action(input: Parameters<typeof api.nutritionAction>[0], message: string) {
    try {
      await api.nutritionAction(input);
      setNote(message);
      await nutrition.refetch();
    } catch { setNote('Não foi possível sincronizar agora. A ação pode ser repetida quando a conexão voltar.'); }
  }

  if (nutrition.isPending) return <Screen><Text style={styles.title}>Nutrição</Text><Text>Carregando seu plano alimentar…</Text></Screen>;
  if (nutrition.isError || !nutrition.data) return <Screen><Text style={styles.title}>Nutrição</Text><Card><Text style={styles.heading}>Não foi possível carregar a nutrição</Text><Text style={styles.body}>O servidor não respondeu. Seu histórico permanece no servidor.</Text><PrimaryButton label="Tentar novamente" onPress={() => void nutrition.refetch()} /></Card></Screen>;

  const meals = (nutrition.data.plan?.content.meals as Meal[] | undefined) ?? [];
  return <Screen><ScrollView contentContainerStyle={styles.content}>
    <Text style={styles.title}>Nutrição</Text>
    <Text style={styles.body}>Plano publicado · {date}</Text>
    {nutrition.data.plan ? <Card><Text style={styles.heading}>{nutrition.data.plan.title}</Text>{nutrition.data.plan.target_kcal ? <Text style={styles.body}>{nutrition.data.plan.target_kcal} kcal · P {nutrition.data.plan.target_protein_g ?? '-'}g · C {nutrition.data.plan.target_carbs_g ?? '-'}g · G {nutrition.data.plan.target_fat_g ?? '-'}g</Text> : null}{meals.length ? meals.map((item, index) => <Card key={`${item.name}-${index}`}><Text style={styles.meal}>{item.time ? `${item.time} · ` : ''}{item.name}</Text><Text style={styles.body}>{(item.items ?? []).map((food) => `${food.qty ?? ''} ${food.unit ?? ''} ${food.food ?? ''}`.trim()).join(' · ')}</Text>{item.notes ? <Text style={styles.body}>{item.notes}</Text> : null}</Card>) : <Text style={styles.body}>Seu plano ainda não tem refeições detalhadas.</Text>}<PrimaryButton label="Segui o plano hoje" onPress={() => void action({ action: 'follow_plan', referenceDate: date }, 'Adesão registrada.')} /></Card> : <Card><Text style={styles.heading}>Nenhum plano alimentar publicado</Text><Text style={styles.body}>Quando seu profissional publicar uma dieta, ela aparecerá aqui.</Text></Card>}
    <Card><Text style={styles.heading}>Água</Text><TextInput accessibilityLabel="Litros de água" keyboardType="decimal-pad" placeholder="Ex.: 2" value={water} onChangeText={setWater} style={styles.input} /><PrimaryButton label="Registrar água" disabled={!water} onPress={() => void action({ action: 'water', referenceDate: date, waterLiters: Number(water.replace(',', '.')) }, 'Água registrada.')} /></Card>
    <Card><Text style={styles.heading}>Registro textual</Text><TextInput accessibilityLabel="Nome da refeição" placeholder="Refeição" value={meal} onChangeText={setMeal} style={styles.input} /><TextInput accessibilityLabel="Descrição do que foi consumido" placeholder="Descreva o que você comeu" value={description} onChangeText={setDescription} multiline style={[styles.input, styles.multiline]} /><PrimaryButton label="Salvar registro" disabled={!meal.trim() || !description.trim()} onPress={() => void action({ action: 'log_meal', referenceDate: date, mealName: meal.trim(), description: description.trim() }, 'Registro salvo.')} /><PrimaryButton label="Repetir registros de ontem" onPress={() => void action({ action: 'repeat_yesterday', referenceDate: date }, 'Registros de ontem repetidos.')} /></Card>
    {nutrition.data.adherence.length ? <Card><Text style={styles.heading}>Adesão recente</Text>{nutrition.data.adherence.slice(0, 7).map((day) => <Text key={day.id} style={styles.body}>{day.reference_date}: {day.followed_plan ? 'seguiu o plano' : 'sem confirmação'} · água {day.water_liters ?? '-'} L</Text>)}</Card> : <Card><Text style={styles.body}>Ainda não há registros de adesão.</Text></Card>}
    {note ? <Text accessibilityRole="alert" style={styles.note}>{note}</Text> : null}<PrimaryButton label="Voltar" onPress={() => router.back()} />
  </ScrollView></Screen>;
}

const styles = StyleSheet.create({
  content: { gap: 12, paddingBottom: 24 }, title: { fontSize: 32, fontWeight: '800', color: '#17202A' }, heading: { fontSize: 20, fontWeight: '700', color: '#17202A' }, meal: { fontWeight: '700', color: '#176B5B' }, body: { color: '#344054', lineHeight: 21 }, input: { minHeight: 48, borderWidth: 1, borderColor: '#D0D5DD', borderRadius: 10, padding: 12, backgroundColor: '#FFF' }, multiline: { minHeight: 88, textAlignVertical: 'top' }, note: { color: '#176B5B', fontWeight: '700' },
});
