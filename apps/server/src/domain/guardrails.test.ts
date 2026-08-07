import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { deriveSafetyMode, evaluateAiEligibility, validateGeneratedDiet, validateGeneratedWorkout } from './guardrails.js';
import type { Anamnesis, Student } from '../lib/db.js';

function makeStudent(over: Partial<Student> = {}): Student {
  return {
    id: 's1',
    profile: 'ai',
    status: 'active',
    full_name: 'Teste',
    email: null,
    birth_date: '1990-01-01',
    sex: 'female',
    height_cm: 165,
    timezone: 'America/Sao_Paulo',
    locale: 'pt-BR',
    terms_accepted_at: '2026-01-01T00:00:00Z',
    health_disclaimer_ack_at: '2026-01-01T00:00:00Z',
    last_seen_at: null,
    created_at: '2026-01-01T00:00:00Z',
    checkin_cadence: 'daily',
    reminder_hour: 19,
    communication_tone: 'friendly',
    wants_weight_reminder: true,
    wants_weekly_summary: true,
    wants_meal_reminder: false,
    first_commitment: null,
    first_weekly_summary_at: null,
    consecutive_missed_checkins: 0,
    ...over,
  };
}

function makeAnamnesis(over: Partial<Anamnesis> = {}): Anamnesis {
  return {
    id: 'a1',
    student_id: 's1',
    version: 1,
    answers: {},
    weight_kg: 65,
    activity_level: 'moderate',
    goal: 'fat_loss',
    training_days_per_week: 4,
    has_chronic_condition: false,
    chronic_conditions: [],
    takes_medication: false,
    medications: [],
    food_allergies: [],
    dietary_restrictions: [],
    injuries: [],
    is_pregnant_or_breastfeeding: false,
    has_eating_disorder_history: false,
    completed_at: '2026-01-02T00:00:00Z',
    success_definition: null,
    has_existing_plan: null,
    existing_plan_source: null,
    diet_attempt_duration: null,
    meal_prep_minutes: null,
    primary_barrier: null,
    ...over,
  };
}

describe('evaluateAiEligibility', () => {
  test('libera aluno adulto, saudável e com anamnese completa', () => {
    const v = evaluateAiEligibility(makeStudent(), makeAnamnesis());
    assert.equal(v.allowed, true);
    assert.deepEqual(v.blocks, []);
  });

  test('bloqueia sem anamnese e orienta o próximo passo', () => {
    const v = evaluateAiEligibility(makeStudent(), null);
    assert.equal(v.allowed, false);
    assert.ok(v.blocks.includes('no_anamnesis'));
    assert.match(v.message ?? '', /anamnese/i);
  });

  test('bloqueia anamnese iniciada mas não concluída', () => {
    const v = evaluateAiEligibility(makeStudent(), makeAnamnesis({ completed_at: null }));
    assert.equal(v.allowed, false);
    assert.ok(v.blocks.includes('incomplete_anamnesis'));
  });

  test('bloqueia menor de idade', () => {
    const v = evaluateAiEligibility(makeStudent({ birth_date: '2015-01-01' }), makeAnamnesis());
    assert.equal(v.allowed, false);
    assert.ok(v.blocks.includes('minor'));
  });

  test('bloqueia gestante ou lactante', () => {
    const v = evaluateAiEligibility(
      makeStudent(),
      makeAnamnesis({ is_pregnant_or_breastfeeding: true }),
    );
    assert.equal(v.allowed, false);
    assert.ok(v.blocks.includes('pregnancy'));
  });

  test('bloqueia histórico de transtorno alimentar', () => {
    const v = evaluateAiEligibility(
      makeStudent(),
      makeAnamnesis({ has_eating_disorder_history: true }),
    );
    assert.equal(v.allowed, false);
    assert.ok(v.blocks.includes('eating_disorder_history'));
  });

  test('bloqueia condição crônica declarada', () => {
    const v = evaluateAiEligibility(
      makeStudent(),
      makeAnamnesis({ has_chronic_condition: true, chronic_conditions: ['diabetes tipo 2'] }),
    );
    assert.equal(v.allowed, false);
    assert.ok(v.blocks.includes('chronic_condition'));
  });

  test('bloqueia medicação de uso contínuo', () => {
    const v = evaluateAiEligibility(
      makeStudent(),
      makeAnamnesis({ takes_medication: true, medications: ['levotiroxina'] }),
    );
    assert.equal(v.allowed, false);
    assert.ok(v.blocks.includes('medication'));
  });

  test('bloqueia condição crônica mesmo quando a lista clínica veio sem detalhe', () => {
    const v = evaluateAiEligibility(makeStudent(), makeAnamnesis({ has_chronic_condition: true, chronic_conditions: [] }));
    assert.ok(v.blocks.includes('chronic_condition'));
  });

  test('bloqueia medicação contínua mesmo quando a lista veio sem detalhe', () => {
    const v = evaluateAiEligibility(makeStudent(), makeAnamnesis({ takes_medication: true, medications: [] }));
    assert.ok(v.blocks.includes('medication'));
  });

  test('bloqueia IMC em extremo', () => {
    // 45 kg / 1,65 m => IMC 16,5
    const magro = evaluateAiEligibility(
      makeStudent(),
      makeAnamnesis({ weight_kg: 45 }),
    );
    assert.ok(magro.blocks.includes('extreme_bmi'));

    // 100 kg / 1,65 m => IMC 36,7
    const obeso = evaluateAiEligibility(
      makeStudent(),
      makeAnamnesis({ weight_kg: 100 }),
    );
    assert.ok(obeso.blocks.includes('extreme_bmi'));
  });

  test('bloqueia sem aceite dos termos', () => {
    const v = evaluateAiEligibility(
      makeStudent({ terms_accepted_at: null }),
      makeAnamnesis(),
    );
    assert.equal(v.allowed, false);
    assert.ok(v.blocks.includes('terms_not_accepted'));
  });

  test('alergia é ressalva, não bloqueio', () => {
    const v = evaluateAiEligibility(
      makeStudent(),
      makeAnamnesis({ food_allergies: ['amendoim'] }),
    );
    assert.equal(v.allowed, true);
    assert.ok(v.cautions.some((c) => c.includes('amendoim')));
  });

  test('nunca vaza mensagem de bloqueio quando está liberado', () => {
    const v = evaluateAiEligibility(makeStudent(), makeAnamnesis());
    assert.equal(v.message, undefined);
  });

  test('marca restrição que não está no catálogo como WARN', () => {
    const v = evaluateAiEligibility(makeStudent(), makeAnamnesis({ dietary_restrictions: ['sem histamina'] }));
    assert.equal(v.allowed, true);
    assert.ok(v.cautions.some((item) => item.includes('restriction_not_mapped')));
  });
});

describe('safetyMode (Sprint 12)', () => {
  test('standard: liberado e sem ressalvas', () => {
    // answers precisa de 3+ chaves — com menos, o próprio guardrail gera a
    // ressalva 'context_insufficient' e o caso deixa de ser standard.
    const anamnesis = makeAnamnesis({ answers: { a: 1, b: 2, c: 3 } });
    const v = evaluateAiEligibility(makeStudent(), anamnesis);
    assert.deepEqual(v.cautions, []);
    assert.equal(v.safetyMode, 'standard');
  });

  test('professional_recommended: liberado, mas com ressalva', () => {
    const v = evaluateAiEligibility(makeStudent(), makeAnamnesis({ food_allergies: ['amendoim'] }));
    assert.equal(v.allowed, true);
    assert.equal(v.safetyMode, 'professional_recommended');
  });

  test('tracking_only: bloqueio de saúde, mas anamnese/termos completos', () => {
    for (const anamnesisOverride of [
      { is_pregnant_or_breastfeeding: true },
      { has_eating_disorder_history: true },
      { has_chronic_condition: true, chronic_conditions: ['diabetes tipo 2'] },
      { takes_medication: true, medications: ['levotiroxina'] },
      { weight_kg: 45 },
    ] as Partial<Anamnesis>[]) {
      const v = evaluateAiEligibility(makeStudent(), makeAnamnesis(anamnesisOverride));
      assert.equal(v.safetyMode, 'tracking_only', JSON.stringify(anamnesisOverride));
    }
    assert.equal(evaluateAiEligibility(makeStudent({ birth_date: '2015-01-01' }), makeAnamnesis()).safetyMode, 'tracking_only');
  });

  test('restricted: falta base (sem anamnese, anamnese incompleta ou termos)', () => {
    assert.equal(evaluateAiEligibility(makeStudent(), null).safetyMode, 'restricted');
    assert.equal(evaluateAiEligibility(makeStudent(), makeAnamnesis({ completed_at: null })).safetyMode, 'restricted');
    assert.equal(evaluateAiEligibility(makeStudent({ terms_accepted_at: null }), makeAnamnesis()).safetyMode, 'restricted');
  });

  test('restricted vence tracking_only quando os dois blocks coexistem', () => {
    const v = evaluateAiEligibility(makeStudent({ terms_accepted_at: null }), makeAnamnesis({ is_pregnant_or_breastfeeding: true }));
    assert.ok(v.blocks.includes('terms_not_accepted') && v.blocks.includes('pregnancy'));
    assert.equal(v.safetyMode, 'restricted');
  });

  test('deriveSafetyMode é pura e não reavalia a anamnese', () => {
    assert.equal(deriveSafetyMode({ blocks: [], cautions: [] }), 'standard');
    assert.equal(deriveSafetyMode({ blocks: [], cautions: ['algo'] }), 'professional_recommended');
    assert.equal(deriveSafetyMode({ blocks: ['extreme_bmi'], cautions: [] }), 'tracking_only');
    assert.equal(deriveSafetyMode({ blocks: ['no_anamnesis'], cautions: [] }), 'restricted');
  });
});

describe('validateGeneratedDiet', () => {
  const ok = { target_kcal: 2000, content: { meals: [{}, {}, {}, {}] } };

  test('aceita plano coerente', () => {
    assert.deepEqual(validateGeneratedDiet(ok, 2000), []);
  });

  test('rejeita alvo calórico perigosamente baixo', () => {
    const problems = validateGeneratedDiet({ target_kcal: 900, content: ok.content }, 2000);
    assert.ok(problems.some((p) => p.includes('1200')));
  });

  test('rejeita desvio grande do alvo calculado', () => {
    const problems = validateGeneratedDiet({ target_kcal: 3000, content: ok.content }, 2000);
    assert.ok(problems.some((p) => p.includes('distante')));
  });

  test('rejeita plano com poucas refeições', () => {
    const problems = validateGeneratedDiet({ target_kcal: 2000, content: { meals: [{}] } }, 2000);
    assert.ok(problems.some((p) => p.includes('refeições')));
  });

  test('detecta alimento incompatível com alergia absoluta', () => {
    const problems = validateGeneratedDiet({ target_kcal: 2000, content: { meals: [{ items: [{ food: 'pasta de amendoim' }] }, {}, {}] } }, 2000, ['amendoim']);
    assert.ok(problems.some((item) => item.includes('absolute restriction')));
  });
});

describe('validateGeneratedWorkout', () => {
  test('aceita treino dentro dos dias disponíveis', () => {
    const plan = { content: { sessions: [{ exercises: [{}, {}, {}] }, { exercises: [{}, {}] }] } };
    assert.deepEqual(validateGeneratedWorkout(plan, 4), []);
  });

  test('rejeita mais sessões que dias disponíveis', () => {
    const plan = { content: { sessions: Array(6).fill({ exercises: [{}] }) } };
    const problems = validateGeneratedWorkout(plan, 3);
    assert.ok(problems.some((p) => p.includes('sessões para 3 dias')));
  });

  test('rejeita sessão vazia', () => {
    const plan = { content: { sessions: [{ exercises: [] }] } };
    assert.ok(validateGeneratedWorkout(plan, 3).some((p) => p.includes('sem exercícios')));
  });

  test('rejeita volume absurdo por sessão', () => {
    const plan = { content: { sessions: [{ exercises: Array(20).fill({}) }] } };
    assert.ok(validateGeneratedWorkout(plan, 3).some((p) => p.includes('excessivo')));
  });
});
