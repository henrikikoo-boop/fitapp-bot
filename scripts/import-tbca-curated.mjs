#!/usr/bin/env node
/**
 * Etapa 6 — seed curado TBCA.
 *
 * Busca no portal oficial (tbca.net.br) uma lista fechada de alimentos comuns
 * da dieta BR, extrai macros por 100 g da página de composição e faz upsert
 * em `food_composition_items` (source_code = 'tbca').
 *
 * Uso:
 *   node scripts/import-tbca-curated.mjs              # busca + grava no banco
 *   node scripts/import-tbca-curated.mjs --dry-run    # só gera data/foods/tbca-core.json
 *   node scripts/import-tbca-curated.mjs --from-json  # importa do JSON já gerado
 *
 * Citação (exigida pela TBCA para divulgação sem fins comerciais):
 *   Tabela Brasileira de Composição de Alimentos (TBCA). Universidade de
 *   São Paulo (USP). Centro de Pesquisa em Alimentos (FoRC). Versão 7.3.
 *   São Paulo, 2025. Disponível em http://www.fcf.usp.br/tbca.
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
const OUT_JSON = join(ROOT, 'data/foods/tbca-core.json');
const BASE = 'https://www.tbca.net.br/base-dados';
const UA = 'CadiaBot/1.0 (+https://app.rafiqueai.com.br; contato operacional; uso não comercial citando TBCA/USP)';

/** Consultas curadas — termos curtos que a busca TBCA resolve bem. */
const QUERIES = [
  'arroz polido cozido',
  'arroz integral cozido',
  'feijão carioca cozido',
  'feijão preto cozido',
  'lentilha cozida',
  'grão-de-bico cozido',
  'frango peito grelhado',
  'frango coxa assada',
  'patinho grelhado',
  'alcatra grelhada',
  'carne moída refogada',
  'lombo suíno grelhado',
  'tilápia grelhada',
  'salmão grelhado',
  'ovo cozido',
  'omelete',
  'leite integral',
  'leite desnatado',
  'iogurte natural',
  'queijo minas frescal',
  'mussarela',
  'queijo cottage',
  'requeijão',
  'pão francês',
  'pão de forma integral',
  'tapioca',
  'batata inglesa cozida',
  'batata-doce cozida',
  'mandioca cozida',
  'inhame cozido',
  'macarrão cozido',
  'aveia flocos',
  'granola',
  'banana nanica',
  'banana prata',
  'maçã',
  'laranja pera',
  'mamão formosa',
  'manga',
  'abacate',
  'morango',
  'uva',
  'melancia',
  'abacaxi',
  'açaí polpa',
  'tomate',
  'alface crespa',
  'rúcula',
  'brócolis cozido',
  'couve refogada',
  'espinafre',
  'cenoura cozida',
  'abobrinha cozida',
  'berinjela',
  'pepino',
  'cebola',
  'alho',
  'azeite de oliva',
  'óleo de soja',
  'manteiga',
  'castanha-do-brasil',
  'amendoim',
  'castanha-de-caju',
  'linhaça',
  'chia',
  'atum conserva',
  'sardinha conserva',
  'hambúrguer',
  'presunto',
  'peito de peru',
  'tofu',
  'leite de soja',
  'feijoada',
  'farofa',
  'couve-flor cozida',
  'ervilha',
  'milho verde',
  'beterraba cozida',
  'mel',
  'açúcar refinado',
  'café',
  'suco de laranja',
  'água de coco',
  'batata frita',
  'pizza',
  'sorvete',
  'chocolate ao leite',
  'cream cracker',
];

function normalize(name) {
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase();
}

function parseNumber(raw) {
  if (raw == null) return null;
  const s = String(raw).trim().toLowerCase();
  if (!s || s === 'tr' || s === 'na' || s === '-' || s === 'nd') return null;
  const n = Number(s.replace(/\./g, '').replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function fetchText(url, init = {}) {
  const res = await fetch(url, {
    ...init,
    headers: {
      'User-Agent': UA,
      Accept: 'text/html,application/xhtml+xml',
      ...(init.headers ?? {}),
    },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return res.text();
}

function pickBestResult(query, rows) {
  const q = normalize(query);
  const qTokens = q.split(/[^a-z0-9]+/).filter(Boolean);
  const scored = rows.map((row) => {
    const name = normalize(row.name);
    let score = 0;
    if (name === q) score += 100;
    if (name.startsWith(q)) score += 50;
    if (name.includes(q)) score += 40;
    for (const token of qTokens) {
      if (name.includes(token)) score += 5;
    }
    // Prefer simple preparations for meal planning.
    if (/\bcozid|\bgrelhad|\bassad|\bcru|\bin natura|\bnatural/.test(name)) score += 8;
    // Prefer shorter / fewer ingredients (avoid "Banana … à milanesa").
    score -= Math.min(30, Math.floor(name.length / 12));
    if (/, c\/ /.test(name) || / c\/ /.test(name)) score -= 8;
    if (/fast food|c\/ cobertura|chocolate|frit[oa] em immers|bacon|carameliz|mcdonald|sundae|bombom/.test(name)) score -= 25;
    return { ...row, score };
  });
  scored.sort((a, b) => b.score - a.score);
  return scored[0] ?? null;
}

function parseSearchResults(html) {
  const rows = [];
  const re = /<tr><td><a href='([^']+)'>([^<]+)<\/a><\/td><td><a href='[^']+'>([\s\S]*?)<\/a><\/td>/gi;
  let m;
  while ((m = re.exec(html))) {
    const href = m[1];
    const code = m[2].replace(/&nbsp;/g, ' ').trim();
    const name = m[3]
      .replace(/<[^>]+>/g, '')
      .replace(/&nbsp;/g, ' ')
      .replace(/&amp;/g, '&')
      .replace(/&ccedil;/g, 'ç')
      .replace(/&otilde;/g, 'õ')
      .replace(/&aacute;/g, 'á')
      .replace(/&eacute;/g, 'é')
      .replace(/&iacute;/g, 'í')
      .replace(/&oacute;/g, 'ó')
      .replace(/&uacute;/g, 'ú')
      .replace(/&atilde;/g, 'ã')
      .replace(/&acirc;/g, 'â')
      .replace(/&ocirc;/g, 'ô')
      .replace(/\s+/g, ' ')
      .trim();
    if (!href.includes('int_composicao_alimentos.php')) continue;
    rows.push({ code, name, href });
  }
  return rows;
}

function parseComposition(html) {
  const macros = {
    energy_kcal: null,
    protein_g: null,
    carbohydrate_g: null,
    lipid_g: null,
    fiber_g: null,
  };
  const micronutrients = {};
  const rowRe = /<tr><td>([^<]+)<\/td><td>([^<]*)<\/td><td>([^<]*)<\/td>/gi;
  let m;
  while ((m = rowRe.exec(html))) {
    const component = m[1].trim();
    const unit = m[2].trim().toLowerCase();
    const value = parseNumber(m[3]);
    if (component === 'Energia' && unit === 'kcal') macros.energy_kcal = value;
    else if (component === 'Proteína') macros.protein_g = value;
    else if (component === 'Carboidrato disponível' || component === 'Carboidrato total') {
      // Prefer disponível when both appear — disponível is filled first if we skip overwrite of null only...
      if (component === 'Carboidrato disponível' || macros.carbohydrate_g == null) {
        macros.carbohydrate_g = value;
      }
    } else if (component === 'Lipídios') macros.lipid_g = value;
    else if (component === 'Fibra alimentar') macros.fiber_g = value;
    else if (value != null && ['mg', 'mcg', 'g'].includes(unit)) {
      const key = normalize(component).replace(/[^a-z0-9]+/g, '_');
      if (key) micronutrients[key] = value;
    }
  }
  return { macros, micronutrients };
}

async function searchFood(query) {
  const body = new URLSearchParams({
    guarda: 'tomo1',
    produto: query,
    cmb_grupo: '',
    cmb_tipo_alimento: '',
  });
  const html = await fetchText(`${BASE}/composicao_alimentos.php`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  });
  const rows = parseSearchResults(html);
  return pickBestResult(query, rows);
}

async function fetchFoodDetail(href) {
  const url = href.startsWith('http') ? href : `${BASE}/${href.replace(/^\.\//, '')}`;
  const html = await fetchText(url);
  return parseComposition(html);
}

async function buildCatalog() {
  const items = [];
  const seen = new Set();
  for (const query of QUERIES) {
    process.stdout.write(`· ${query} ... `);
    try {
      const hit = await searchFood(query);
      if (!hit) {
        console.log('sem resultado');
        await sleep(400);
        continue;
      }
      if (seen.has(hit.code)) {
        console.log(`dup ${hit.code}`);
        await sleep(250);
        continue;
      }
      const { macros, micronutrients } = await fetchFoodDetail(hit.href);
      if (macros.energy_kcal == null && macros.protein_g == null) {
        console.log(`sem macros (${hit.code})`);
        await sleep(400);
        continue;
      }
      seen.add(hit.code);
      items.push({
        source_code: 'tbca',
        external_code: hit.code,
        name: hit.name,
        name_normalized: normalize(hit.name),
        portion_basis_g: 100,
        ...macros,
        micronutrients,
        query,
      });
      console.log(`${hit.code} — ${hit.name} (${macros.energy_kcal ?? '?'} kcal)`);
    } catch (err) {
      console.log(`ERRO: ${(err && err.message) || err}`);
    }
    await sleep(500);
  }
  return items;
}

async function upsertItems(items) {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL ausente');
  const pool = new pg.Pool({ connectionString: url, ssl: url.includes('supabase') ? { rejectUnauthorized: false } : undefined });
  let upserted = 0;
  try {
    for (const item of items) {
      await pool.query(
        `insert into food_composition_items (
           source_code, external_code, name, name_normalized, portion_basis_g,
           energy_kcal, protein_g, carbohydrate_g, lipid_g, fiber_g, micronutrients
         ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb)
         on conflict (source_code, external_code) do update set
           name = excluded.name,
           name_normalized = excluded.name_normalized,
           portion_basis_g = excluded.portion_basis_g,
           energy_kcal = excluded.energy_kcal,
           protein_g = excluded.protein_g,
           carbohydrate_g = excluded.carbohydrate_g,
           lipid_g = excluded.lipid_g,
           fiber_g = excluded.fiber_g,
           micronutrients = excluded.micronutrients`,
        [
          item.source_code,
          item.external_code,
          item.name,
          item.name_normalized,
          item.portion_basis_g,
          item.energy_kcal,
          item.protein_g,
          item.carbohydrate_g,
          item.lipid_g,
          item.fiber_g,
          JSON.stringify(item.micronutrients ?? {}),
        ],
      );
      upserted += 1;
    }
  } finally {
    await pool.end();
  }
  return upserted;
}

async function main() {
  const args = new Set(process.argv.slice(2));
  mkdirSync(dirname(OUT_JSON), { recursive: true });

  let items;
  if (args.has('--from-json')) {
    if (!existsSync(OUT_JSON)) throw new Error(`${OUT_JSON} não existe`);
    items = JSON.parse(readFileSync(OUT_JSON, 'utf8')).items;
    console.log(`lidos ${items.length} itens de ${OUT_JSON}`);
  } else {
    items = await buildCatalog();
    writeFileSync(
      OUT_JSON,
      JSON.stringify(
        {
          source: 'tbca',
          citation:
            'Tabela Brasileira de Composição de Alimentos (TBCA). Universidade de São Paulo (USP). Centro de Pesquisa em Alimentos (FoRC). Versão 7.3. São Paulo, 2025. http://www.fcf.usp.br/tbca',
          generated_at: new Date().toISOString(),
          count: items.length,
          items,
        },
        null,
        2,
      ),
    );
    console.log(`\nsalvo ${items.length} itens em ${OUT_JSON}`);
  }

  if (args.has('--dry-run')) {
    console.log('dry-run: banco não alterado');
    return;
  }

  const n = await upsertItems(items);
  console.log(`upsert ${n} linhas em food_composition_items`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
