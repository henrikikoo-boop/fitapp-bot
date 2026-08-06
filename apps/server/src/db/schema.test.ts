import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import pg from 'pg';

/**
 * Testes de integração contra um Postgres de verdade.
 *
 * Validam o que teste unitário não alcança: as restrições do banco, as
 * políticas de RLS e a função de exclusão de dados. São exatamente as regras
 * em que "parece certo no código" não vale nada — quem decide é o Postgres.
 *
 * Rodar:
 *   TEST_DATABASE_URL=postgres://user@127.0.0.1:55432/fitapp_test npm test
 *
 * Sem a variável, a suíte inteira é pulada — `npm test` continua funcionando
 * numa máquina sem banco.
 */

const DATABASE_URL = process.env.TEST_DATABASE_URL;
const MIGRATIONS = [
  '0001_init.sql',
  '0002_rls.sql',
  '0003_invites.sql',
  '0008_body_measurements_and_skinfolds.sql',
  '0009_bilateral_calf_measurements.sql',
  '0016_phase4_operations_sync.sql',
];

// Emula o que o Supabase fornece: schema `auth` com uid() lendo o claim do JWT.
const SUPABASE_STUB = `
  create schema if not exists auth;
  do $$ begin
    if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon; end if;
    if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated; end if;
    if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role; end if;
  end $$;
  create or replace function auth.uid() returns uuid
  language sql stable as $$
    select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
  $$;
`;

describe('esquema do banco', { skip: !DATABASE_URL ? 'TEST_DATABASE_URL não definida' : false }, () => {
  let db: pg.Client;

  before(async () => {
    db = new pg.Client({ connectionString: DATABASE_URL });
    await db.connect();

    // Recria do zero a cada execução: teste que depende de estado anterior
    // passa sozinho e falha em conjunto.
    await db.query('drop schema if exists public cascade; create schema public;');
    await db.query(SUPABASE_STUB);

    const root = path.resolve(process.cwd(), '../..');
    for (const file of MIGRATIONS) {
      const sql = await readFile(path.join(root, 'db', 'migrations', file), 'utf8');
      await db.query(sql);
    }
  });

  after(async () => {
    await db?.end();
  });

  /** Cria um coach e devolve o id. */
  async function makeCoach(name = 'Coach Teste', email = `c${Date.now()}${Math.random()}@t.com`) {
    const { rows } = await db.query(
      'insert into coaches (full_name, email, auth_user_id) values ($1, $2, gen_random_uuid()) returning id, auth_user_id',
      [name, email],
    );
    return rows[0] as { id: string; auth_user_id: string };
  }

  // --- restrições de integridade -------------------------------------------

  describe('perfil do aluno x vínculo com coach', () => {
    test('aceita aluno avulso sem coach', async () => {
      const { rows } = await db.query(
        "insert into students (profile) values ('basic') returning id, profile",
      );
      assert.equal(rows[0].profile, 'basic');
    });

    test('recusa aluno "coached" sem professor', async () => {
      await assert.rejects(
        () => db.query("insert into students (profile) values ('coached')"),
        /students_profile_coach_consistency/,
        'o banco deveria impedir aluno com professor sem coach_id',
      );
    });

    test('recusa aluno avulso COM professor', async () => {
      const coach = await makeCoach();
      await assert.rejects(
        () => db.query("insert into students (profile, coach_id) values ('ai', $1)", [coach.id]),
        /students_profile_coach_consistency/,
        'aluno avulso não pode ter coach_id',
      );
    });

    test('aceita aluno "coached" com professor', async () => {
      const coach = await makeCoach();
      const { rows } = await db.query(
        "insert into students (profile, coach_id) values ('coached', $1) returning profile",
        [coach.id],
      );
      assert.equal(rows[0].profile, 'coached');
    });
  });

  describe('planos', () => {
    test('permite apenas um plano ativo por tipo', async () => {
      const { rows: s } = await db.query("insert into students (profile) values ('basic') returning id");
      const studentId = s[0].id;

      await db.query(
        "insert into plans (student_id, kind, status, title, created_by) values ($1,'diet','active','A','coach')",
        [studentId],
      );

      await assert.rejects(
        () =>
          db.query(
            "insert into plans (student_id, kind, status, title, created_by, version) values ($1,'diet','active','B','coach',2)",
            [studentId],
          ),
        /plans_one_active_per_kind/,
        'dois planos de dieta ativos não podem coexistir',
      );

      // Treino ativo em paralelo é legítimo — o índice é por tipo.
      const { rows } = await db.query(
        "insert into plans (student_id, kind, status, title, created_by) values ($1,'workout','active','T','coach') returning id",
        [studentId],
      );
      assert.ok(rows[0].id);
    });

    test('recusa plano de IA ativo sem registro de geração', async () => {
      const { rows: s } = await db.query("insert into students (profile) values ('ai') returning id");
      await assert.rejects(
        () =>
          db.query(
            "insert into plans (student_id, kind, status, title, created_by) values ($1,'diet','active','IA','ai')",
            [s[0].id],
          ),
        /plans_ai_requires_release/,
        'plano de IA não pode entrar em vigor sem auditoria da geração',
      );
    });

    test('aceita plano de IA em revisão sem geração vinculada', async () => {
      const { rows: s } = await db.query("insert into students (profile) values ('ai') returning id");
      const { rows } = await db.query(
        "insert into plans (student_id, kind, status, title, created_by) values ($1,'diet','pending_review','IA','ai') returning status",
        [s[0].id],
      );
      assert.equal(rows[0].status, 'pending_review');
    });
  });

  describe('check-ins', () => {
    test('impede dois check-ins do mesmo tipo no mesmo dia', async () => {
      const { rows: s } = await db.query("insert into students (profile) values ('basic') returning id");
      await db.query(
        "insert into checkins (student_id, kind, reference_date) values ($1,'daily','2026-07-30')",
        [s[0].id],
      );
      await assert.rejects(
        () =>
          db.query(
            "insert into checkins (student_id, kind, reference_date) values ($1,'daily','2026-07-30')",
            [s[0].id],
          ),
        /checkins_student_id_kind_reference_date_key/,
      );
    });

    test('recusa aderência fora de 0-100', async () => {
      const { rows: s } = await db.query("insert into students (profile) values ('basic') returning id");
      await assert.rejects(
        () =>
          db.query(
            "insert into checkins (student_id, reference_date, diet_adherence_pct) values ($1,'2026-07-01',150)",
            [s[0].id],
          ),
        /diet_adherence_pct/,
      );
    });
  });

  describe('idempotência e sync da Fase 4', () => {
    test('repete a mesma operação sem duplicar o efeito ou o change-log', async () => {
      const coach = await makeCoach('Coach Sync');
      const { rows: students } = await db.query(
        "insert into students (profile, coach_id) values ('coached',$1) returning id", [coach.id],
      );
      const operationId = 'sync-operation-001';
      const payload = JSON.stringify({ studentId: students[0].id, referenceDate: '2026-08-03', kind: 'daily', weightKg: 80 });
      const hash = 'a'.repeat(64);
      const first = await db.query(
        `select apply_checkin_sync_operation($1, $2, $3, 'upsert', $4::jsonb, null) as result`,
        [coach.id, operationId, hash, payload],
      );
      const second = await db.query(
        `select apply_checkin_sync_operation($1, $2, $3, 'upsert', $4::jsonb, null) as result`,
        [coach.id, operationId, hash, payload],
      );

      assert.deepEqual(second.rows[0].result, first.rows[0].result);
      const { rows: count } = await db.query(
        `select count(*)::int as n from checkins c join students s on s.id = c.student_id where s.id = $1`,
        [students[0].id],
      );
      const { rows: changes } = await db.query(
        `select count(*)::int as n from sync_changes where coach_id = $1 and operation_id = $2`,
        [coach.id, operationId],
      );
      assert.equal(count[0].n, 1);
      assert.equal(changes[0].n, 1);
    });

    test('rejeita reutilização da operação com payload diferente e webhook duplicado', async () => {
      const coach = await makeCoach('Coach Idempotência');
      const { rows: students } = await db.query(
        "insert into students (profile, coach_id) values ('coached',$1) returning id", [coach.id],
      );
      const base = JSON.stringify({ studentId: students[0].id, referenceDate: '2026-08-04', kind: 'daily' });
      await db.query(
        `select apply_checkin_sync_operation($1, 'sync-operation-002', $2, 'upsert', $3::jsonb, null)`,
        [coach.id, 'b'.repeat(64), base],
      );
      await assert.rejects(
        () => db.query(
          `select apply_checkin_sync_operation($1, 'sync-operation-002', $2, 'upsert', $3::jsonb, null)`,
          [coach.id, 'c'.repeat(64), base],
        ),
        /operation_id_reused_with_different_payload/,
      );

      const first = await db.query(
        `select claim_webhook_delivery('telegram', 'update-001', $1) as claimed`, ['d'.repeat(64)],
      );
      const duplicate = await db.query(
        `select claim_webhook_delivery('telegram', 'update-001', $1) as claimed`, ['d'.repeat(64)],
      );
      assert.equal(first.rows[0].claimed, true);
      assert.equal(duplicate.rows[0].claimed, false);
    });
  });

  describe('medidas laterais e Pollock 7', () => {
    test('aceita medidas bilaterais e uma avaliação das sete dobras', async () => {
      const { rows: s } = await db.query("insert into students (profile) values ('basic') returning id");
      const { rows: m } = await db.query(
        `insert into measurements (
          student_id, arm_left_relaxed_cm, arm_right_relaxed_cm,
          arm_left_contracted_cm, arm_right_contracted_cm,
          thigh_left_cm, thigh_right_cm, forearm_left_cm, forearm_right_cm,
          calf_left_cm, calf_right_cm
        ) values ($1, 30, 31, 33, 34, 55, 56, 25, 26, 37, 38) returning id`,
        [s[0].id],
      );

      const { rows } = await db.query(
        `insert into skinfold_assessments (
          student_id, measurement_id, chest_mm, midaxillary_mm, triceps_mm,
          subscapular_mm, abdominal_mm, suprailiac_mm, thigh_mm, sum7_mm,
          age_years, sex, estimated_body_fat_pct
        ) values ($1, $2, 10, 10, 10, 10, 10, 10, 10, 70, 30, 'male', 8.7)
        returning sum7_mm, sex`,
        [s[0].id, m[0].id],
      );

      assert.equal(rows[0].sum7_mm, '70.0');
      assert.equal(rows[0].sex, 'male');
    });

    test('recusa circunferência fora do limite da nova coluna', async () => {
      const { rows: s } = await db.query("insert into students (profile) values ('basic') returning id");
      await assert.rejects(
        () => db.query(
          'insert into measurements (student_id, forearm_left_cm) values ($1, 9)',
          [s[0].id],
        ),
        /measurements_forearm_left_cm_check/,
      );
    });
  });

  describe('convites', () => {
    test('código é único', async () => {
      const coach = await makeCoach();
      await db.query(
        "insert into invite_codes (code, kind, coach_id, expires_at) values ('ABCD2345','student_invite',$1, now() + interval '7 days')",
        [coach.id],
      );
      await assert.rejects(
        () =>
          db.query(
            "insert into invite_codes (code, kind, coach_id, expires_at) values ('ABCD2345','coach_link',$1, now() + interval '7 days')",
            [coach.id],
          ),
        /invite_codes_code_key/,
      );
    });

    test('resgate concorrente só é aceito uma vez', async () => {
      const coach = await makeCoach();
      const { rows: inv } = await db.query(
        "insert into invite_codes (code, kind, coach_id, expires_at) values ('WXYZ6789','student_invite',$1, now() + interval '7 days') returning id",
        [coach.id],
      );

      // Duas tentativas com a mesma guarda `redeemed_at is null` — a segunda
      // não encontra linha, que é o que impede dois alunos usarem o código.
      const first = await db.query(
        'update invite_codes set redeemed_at = now() where id = $1 and redeemed_at is null returning id',
        [inv[0].id],
      );
      const second = await db.query(
        'update invite_codes set redeemed_at = now() where id = $1 and redeemed_at is null returning id',
        [inv[0].id],
      );

      assert.equal(first.rowCount, 1);
      assert.equal(second.rowCount, 0);
    });
  });

  // --- exclusão de dados (LGPD) --------------------------------------------

  describe('delete_student_data', () => {
    test('apaga dados de saúde e anonimiza o financeiro', async () => {
      const coach = await makeCoach();
      const { rows: s } = await db.query(
        "insert into students (profile, coach_id, full_name) values ('coached',$1,'Para Apagar') returning id",
        [coach.id],
      );
      const studentId = s[0].id;

      await db.query(
        'insert into anamneses (student_id, weight_kg, completed_at) values ($1, 70, now())',
        [studentId],
      );
      await db.query('insert into measurements (student_id, weight_kg) values ($1, 70)', [studentId]);
      await db.query(
        "insert into checkins (student_id, reference_date) values ($1, '2026-07-01')",
        [studentId],
      );
      await db.query(
        "insert into plans (student_id, kind, title, created_by) values ($1,'diet','P','coach')",
        [studentId],
      );
      await db.query(
        "insert into student_channels (student_id, kind, external_id) values ($1,'telegram','999')",
        [studentId],
      );
      await db.query(
        "insert into messages (kind, external_id, student_id, direction) values ('telegram','999',$1,'in')",
        [studentId],
      );
      await db.query(
        "insert into payments (student_id, amount_cents, status, stripe_invoice_id) values ($1, 4990, 'paid', 'in_teste_1')",
        [studentId],
      );
      await db.query(
        "insert into ai_generations (student_id, purpose, model, provider) values ($1,'diet_plan','m','openrouter')",
        [studentId],
      );

      await db.query('select delete_student_data($1)', [studentId]);

      const count = async (sql: string) => Number((await db.query(sql, [studentId])).rows[0].n);

      assert.equal(await count('select count(*) n from students where id = $1'), 0, 'aluno');
      assert.equal(await count('select count(*) n from anamneses where student_id = $1'), 0, 'anamnese');
      assert.equal(await count('select count(*) n from measurements where student_id = $1'), 0, 'medidas');
      assert.equal(await count('select count(*) n from checkins where student_id = $1'), 0, 'check-ins');
      assert.equal(await count('select count(*) n from plans where student_id = $1'), 0, 'planos');
      assert.equal(await count('select count(*) n from student_channels where student_id = $1'), 0, 'canais');
      assert.equal(await count('select count(*) n from messages where student_id = $1'), 0, 'mensagens');

      // O pagamento continua existindo, sem vínculo com a pessoa.
      const { rows: pay } = await db.query(
        "select student_id, amount_cents from payments where stripe_invoice_id = 'in_teste_1'",
      );
      assert.equal(pay.length, 1, 'o registro fiscal não pode ser apagado');
      assert.equal(pay[0].student_id, null, 'o vínculo com a pessoa tem que sumir');
      assert.equal(pay[0].amount_cents, 4990);

      // Auditoria de IA idem: mantém o registro técnico, perde o vínculo.
      const { rows: gen } = await db.query(
        "select student_id from ai_generations where purpose = 'diet_plan' and student_id is null",
      );
      assert.ok(gen.length >= 1, 'auditoria de IA deve ser anonimizada, não apagada');
    });
  });

  // --- Row Level Security ---------------------------------------------------

  describe('RLS', () => {
    /** Executa como `authenticated` com o JWT de um coach específico. */
    async function asCoach<T>(authUserId: string, fn: () => Promise<T>): Promise<T> {
      await db.query('begin');
      try {
        await db.query('set local role authenticated');
        await db.query(`set local request.jwt.claim.sub = '${authUserId}'`);
        return await fn();
      } finally {
        await db.query('rollback');
      }
    }

    test('coach só enxerga os próprios alunos', async () => {
      const a = await makeCoach('Coach A');
      const b = await makeCoach('Coach B');

      await db.query("insert into students (profile, coach_id, full_name) values ('coached',$1,'Aluno de A')", [a.id]);
      await db.query("insert into students (profile, coach_id, full_name) values ('coached',$1,'Aluno de B')", [b.id]);

      const visto = await asCoach(a.auth_user_id, async () => {
        const { rows } = await db.query('select full_name from students');
        return rows.map((r: { full_name: string }) => r.full_name);
      });

      assert.ok(visto.includes('Aluno de A'), 'deveria ver o próprio aluno');
      assert.ok(!visto.includes('Aluno de B'), 'NÃO pode ver aluno de outro coach');
    });

    test('coach não enxerga check-ins de aluno alheio', async () => {
      const a = await makeCoach('Coach C');
      const b = await makeCoach('Coach D');

      const { rows: sa } = await db.query(
        "insert into students (profile, coach_id) values ('coached',$1) returning id", [a.id],
      );
      const { rows: sb } = await db.query(
        "insert into students (profile, coach_id) values ('coached',$1) returning id", [b.id],
      );

      await db.query("insert into checkins (student_id, reference_date, notes) values ($1,'2026-06-01','de A')", [sa[0].id]);
      await db.query("insert into checkins (student_id, reference_date, notes) values ($1,'2026-06-01','de B')", [sb[0].id]);

      const notas = await asCoach(a.auth_user_id, async () => {
        const { rows } = await db.query('select notes from checkins');
        return rows.map((r: { notes: string }) => r.notes);
      });

      assert.deepEqual(notas, ['de A']);
    });

    test('coach não consegue vincular aluno de outro coach a si mesmo', async () => {
      const a = await makeCoach('Coach E');
      const b = await makeCoach('Coach F');
      const { rows: sb } = await db.query(
        "insert into students (profile, coach_id) values ('coached',$1) returning id", [b.id],
      );

      const afetadas = await asCoach(a.auth_user_id, async () => {
        const r = await db.query('update students set coach_id = $1 where id = $2', [a.id, sb[0].id]);
        return r.rowCount;
      });

      assert.equal(afetadas, 0, 'a política de UPDATE deveria bloquear o roubo de aluno');
    });

    test('tabelas internas do bot são inacessíveis pelo painel', async () => {
      const a = await makeCoach('Coach G');
      await db.query(
        "insert into conversation_states (kind, external_id, step) values ('telegram','555','idle')",
      );

      const linhas = await asCoach(a.auth_user_id, async () => {
        const { rows } = await db.query('select * from conversation_states');
        return rows.length;
      });

      // RLS ligada e sem policy: nenhuma linha, para ninguém.
      assert.equal(linhas, 0);
    });

    test('sessão sem JWT não enxerga nada', async () => {
      await makeCoach('Coach H');
      await db.query('begin');
      try {
        await db.query('set local role authenticated');
        const { rows } = await db.query('select * from students');
        assert.equal(rows.length, 0, 'sem identidade não pode haver leitura');
      } finally {
        await db.query('rollback');
      }
    });

    test('change-log de outro coach não atravessa o tenant no RLS', async () => {
      const a = await makeCoach('Coach RLS Sync A');
      const b = await makeCoach('Coach RLS Sync B');
      await db.query(
        `insert into sync_changes (coach_id, entity, entity_id, action, version, operation_id)
         values ($1, 'checkin', gen_random_uuid(), 'delete', 1, 'rls-a')`, [a.id],
      );
      await db.query(
        `insert into sync_changes (coach_id, entity, entity_id, action, version, operation_id)
         values ($1, 'checkin', gen_random_uuid(), 'delete', 1, 'rls-b')`, [b.id],
      );
      const visible = await asCoach(a.auth_user_id, async () => {
        const { rows } = await db.query('select operation_id from sync_changes order by operation_id');
        return rows.map((row: { operation_id: string }) => row.operation_id);
      });
      assert.deepEqual(visible, ['rls-a']);
    });
  });
});
