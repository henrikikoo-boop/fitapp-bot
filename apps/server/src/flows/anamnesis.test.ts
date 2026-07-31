import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { ANAMNESIS_STEPS, nextStep, splitAnswers, stepById, type AnswerValue } from './anamnesis.js';

const ok = (r: { value: AnswerValue } | { error: string }) => {
  assert.ok('value' in r, `esperava sucesso, veio: ${JSON.stringify(r)}`);
  return r.value;
};
const fail = (r: { value: AnswerValue } | { error: string }) => {
  assert.ok('error' in r, `esperava erro, veio: ${JSON.stringify(r)}`);
};

describe('validação de respostas', () => {
  test('peso aceita vírgula decimal', () => {
    assert.equal(ok(stepById('weight_kg')!.parse('74,5')), 74.5);
  });

  test('peso aceita "72 kg" com unidade digitada', () => {
    assert.equal(ok(stepById('weight_kg')!.parse('72 kg')), 72);
  });

  test('peso rejeita valor fora da faixa fisiológica', () => {
    fail(stepById('weight_kg')!.parse('700'));
    fail(stepById('weight_kg')!.parse('3'));
  });

  test('data de nascimento aceita DD/MM/AAAA', () => {
    assert.equal(ok(stepById('birth_date')!.parse('15/03/1992')), '1992-03-15');
  });

  test('data de nascimento rejeita dia inexistente', () => {
    fail(stepById('birth_date')!.parse('31/02/1992'));
  });

  test('data de nascimento rejeita formato errado', () => {
    fail(stepById('birth_date')!.parse('1992-03-15'));
    fail(stepById('birth_date')!.parse('ontem'));
  });

  test('sim/não aceita variações comuns', () => {
    const step = stepById('takes_medication')!;
    assert.equal(ok(step.parse('sim')), true);
    assert.equal(ok(step.parse('ans:sim')), true);
    assert.equal(ok(step.parse('NÃO')), false);
    assert.equal(ok(step.parse('n')), false);
    fail(step.parse('talvez'));
  });

  test('lista trata negativa como lista vazia', () => {
    const step = stepById('food_allergies')!;
    assert.deepEqual(ok(step.parse('não')), []);
    assert.deepEqual(ok(step.parse('nenhuma')), []);
    assert.deepEqual(ok(step.parse('-')), []);
  });

  test('lista separa por vírgula e limpa espaços', () => {
    assert.deepEqual(
      ok(stepById('food_allergies')!.parse('amendoim, lactose ,  camarão')),
      ['amendoim', 'lactose', 'camarão'],
    );
  });

  test('dias de treino aceita apenas 0 a 7', () => {
    const step = stepById('training_days_per_week')!;
    assert.equal(ok(step.parse('4')), 4);
    assert.equal(ok(step.parse('0')), 0);
    fail(step.parse('9'));
  });

  test('escolha aceita o rótulo do botão e o valor final', () => {
    const step = stepById('goal')!;
    assert.equal(ok(step.parse('ans:emagrecer')), 'fat_loss');
    assert.equal(ok(step.parse('fat_loss')), 'fat_loss');
    fail(step.parse('ficar rico'));
  });
});

describe('navegação entre passos', () => {
  test('começa pelo primeiro passo', () => {
    assert.equal(nextStep({})?.id, 'full_name');
  });

  test('pula detalhamento quando a condicional é negativa', () => {
    const answers: Record<string, AnswerValue> = { has_chronic_condition: false };
    assert.equal(nextStep(answers, 'has_chronic_condition')?.id, 'takes_medication');
  });

  test('pergunta o detalhamento quando a condicional é positiva', () => {
    const answers: Record<string, AnswerValue> = { has_chronic_condition: true };
    assert.equal(nextStep(answers, 'has_chronic_condition')?.id, 'chronic_conditions');
  });

  test('não pergunta gestação para sexo masculino', () => {
    const answers: Record<string, AnswerValue> = { sex: 'male' };
    assert.equal(nextStep(answers, 'injuries')?.id, 'has_eating_disorder_history');
  });

  test('pergunta gestação para sexo feminino', () => {
    const answers: Record<string, AnswerValue> = { sex: 'female' };
    assert.equal(nextStep(answers, 'injuries')?.id, 'is_pregnant_or_breastfeeding');
  });

  test('devolve null ao terminar', () => {
    assert.equal(nextStep({ sex: 'male' }, 'has_eating_disorder_history'), null);
  });

  test('todo passo tem id único', () => {
    const ids = ANAMNESIS_STEPS.map((s) => s.id);
    assert.equal(new Set(ids).size, ids.length);
  });
});

describe('splitAnswers', () => {
  test('separa campos do aluno dos campos da anamnese', () => {
    const { studentPatch, anamnesisColumns } = splitAnswers({
      full_name: 'Maria',
      birth_date: '1992-03-15',
      height_cm: 165,
      weight_kg: 62,
      goal: 'fat_loss',
      food_allergies: ['amendoim'],
    });

    assert.deepEqual(studentPatch, {
      full_name: 'Maria',
      birth_date: '1992-03-15',
      height_cm: 165,
    });
    assert.equal(anamnesisColumns.weight_kg, 62);
    assert.equal(anamnesisColumns.goal, 'fat_loss');
    assert.deepEqual(anamnesisColumns.food_allergies, ['amendoim']);
    // height_cm pertence ao aluno, não pode vazar para a anamnese
    assert.equal(anamnesisColumns.height_cm, undefined);
  });
});
