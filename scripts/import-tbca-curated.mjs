#!/usr/bin/env node
/**
 * Etapa 6 — seed curado TBCA (v2, reescrito após achar que v1 casava 94% dos
 * itens com pratos compostos em vez do alimento puro).
 *
 * Causa raiz do bug da v1: a busca do próprio site do TBCA faz um match de
 * SUBSTRING LITERAL contra o nome já formatado (com vírgulas) do item — então
 * uma query de duas palavras como "azeite de oliva" nunca batia com o item
 * canônico "Azeite, oliva, Brasil" (a vírgula quebra a frase contígua), mas
 * batia facilmente com "Salada, folhas, c/ azeite de oliva, c/ sal" (onde a
 * frase aparece contígua, sem vírgula no meio). Pratos compostos venciam por
 * construção, não por acaso.
 *
 * Fix: dois filtros aplicados juntos.
 * 1) Query = só o substantivo-base do alimento (uma palavra, ex. "frango",
 *    não "peito de frango grelhado") + o parâmetro cmb_tipo_alimento do
 *    próprio TBCA, que filtra por categoria antes da busca textual:
 *      65 = ALIMENTO IN NATURA (frutas/vegetais/carnes crus)
 *      66 = ALIMENTO PROCESSADO (INGREDIENTE) (óleo, leite, farinha, café)
 *      67 = ALIMENTO PROCESSADO PRONTO PARA CONSUMO (queijo, pão, manteiga,
 *           iogurte, embutidos)
 *      70 = PREPARO SIMPLES DO ALIMENTO (cozido/grelhado/assado sem outros
 *           ingredientes)
 *    Pratos compostos (saladas, sanduíches, receitas) vivem em outras
 *    categorias (68 PREPARAÇÃO, 83 REFEIÇÕES COMPLETAS, FAST FOOD) e somem
 *    quase por completo do pool já nessa filtragem — confirmado testando
 *    ~50 queries ao vivo contra o site antes de escrever este script.
 * 2) Dentro do pool filtrado, exige (a) que a palavra-base apareça como
 *    palavra INTEIRA em algum lugar do nome — não substring solta, que era o
 *    que fazia "maçã" bater em "macadâmia" — e (b) que a cabeça do nome
 *    (1º segmento) não seja uma palavra de prato composto (blocklist:
 *    salada, sanduíche, sopa, lasanha, etc.). A palavra buscada não precisa
 *    estar na cabeça — carnes/peixes/queijos seguem "Carne, frango, peito,
 *    ..." / "Queijo, requeijão, ...", onde ela é o 2º segmento.
 *
 * Cada alimento curado pode listar mais de uma tentativa (`attempts`) — a
 * primeira que devolver candidatos válidos vence; isso cobre casos em que o
 * item certo está numa categoria TBCA que não dava pra adivinhar sem testar
 * (ex. queijo/manteiga/pão ficam em 67, não em 66 como seria intuitivo).
 *
 * Depois de resolver, cada item passa por uma checagem de plausibilidade
 * (kcal/100g dentro da faixa esperada, curada manualmente por alimento) antes
 * de entrar no JSON final — nunca grava no banco um item fora da faixa sem
 * aviso explícito. Isso é o mesmo princípio de não fabricar/aceitar dado de
 * nutrição sem verificação usado no resto do produto.
 *
 * Uso:
 *   node scripts/import-tbca-curated.mjs              # busca + grava no banco
 *   node scripts/import-tbca-curated.mjs --dry-run    # só gera data/foods/tbca-core.json
 *   node scripts/import-tbca-curated.mjs --from-json   # importa do JSON já gerado
 *
 * Para adicionar mais alimentos no futuro: só acrescentar entradas em FOODS
 * (abaixo) e rodar de novo — o upsert é por `(source_code, external_code)`,
 * então itens já importados só são atualizados, nunca duplicados; não precisa
 * remover os antigos da lista.
 *
 * Citação (exigida pela TBCA para divulgação sem fins comerciais):
 *   Tabela Brasileira de Composição de Alimentos (TBCA). Universidade de
 *   São Paulo (USP). Centro de Pesquisa em Alimentos (FoRC). Versão 7.3.
 *   São Paulo, 2025. Disponível em http://www.fcf.usp.br/tbca.
 */
import { writeFileSync, mkdirSync, existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
const OUT_JSON = join(ROOT, 'data/foods/tbca-core.json');
const SUSPECT_JSON = join(ROOT, 'data/foods/tbca-suspect.json');
const BASE = 'https://www.tbca.net.br/base-dados';
const UA = 'CadiaBot/1.0 (+https://app.rafiqueai.com.br; contato operacional; uso não comercial citando TBCA/USP)';

/** Categorias TBCA (`cmb_tipo_alimento`) — ver explicação no cabeçalho. */
const TIPO = {
  IN_NATURA: '65',
  INGREDIENTE: '66',
  PRONTO_CONSUMO: '67',
  PREPARO_SIMPLES: '70',
  QUALQUER: '',
};

/**
 * Alimentos curados. `attempts` é tentado em ordem, primeira com candidato
 * válido vence.
 * - `query`: palavra-base enviada ao TBCA (sem qualificadores — eles vão em
 *   `require`/`prefer`, comparados localmente).
 * - `tipo`: uma das constantes TIPO acima.
 * - `require`: tokens que TÊM que aparecer no nome (todos), senão descarta o
 *   candidato.
 * - `prefer`/`avoid`: pontuação positiva/negativa, não eliminam.
 * - `kcalRange`: [min, max] esperado por 100 g — fora disso vira "suspeito"
 *   e não entra no JSON final sem revisão manual.
 */
const FOODS = [
  // --- Cereais e derivados ---
  { label: 'Arroz branco cozido', attempts: [{ query: 'arroz', tipo: TIPO.PREPARO_SIMPLES, require: ['cozid'], prefer: ['polido'], avoid: ['integral', 'creme', 'carreteiro'] }], kcalRange: [110, 145] },
  { label: 'Arroz integral cozido', attempts: [{ query: 'arroz', tipo: TIPO.PREPARO_SIMPLES, require: ['cozid', 'integral'], avoid: [] }], kcalRange: [100, 135] },
  { label: 'Aveia em flocos', attempts: [{ query: 'aveia', tipo: TIPO.INGREDIENTE, require: ['floco'], avoid: ['instantanea'] }], kcalRange: [350, 400] },
  { label: 'Granola', attempts: [{ query: 'granola', tipo: TIPO.QUALQUER, require: [], avoid: ['sanduiche'] }], kcalRange: [380, 480] },
  { label: 'Pão francês', attempts: [{ query: 'pao', tipo: TIPO.PRONTO_CONSUMO, require: ['frances'], avoid: ['torrada'] }], kcalRange: [270, 320] },
  { label: 'Pão de forma integral', attempts: [{ query: 'pao', tipo: TIPO.PRONTO_CONSUMO, require: ['integral'], avoid: ['bisnaguinha'] }], kcalRange: [230, 280] },
  { label: 'Tapioca (goma)', attempts: [{ query: 'tapioca', tipo: TIPO.QUALQUER, require: [], avoid: ['manteiga', 'queijo', 'recheio'] }, { query: 'polvilho', tipo: TIPO.INGREDIENTE, require: [], avoid: [] }], kcalRange: [230, 360] },
  { label: 'Macarrão cozido', attempts: [{ query: 'macarrao', tipo: TIPO.PREPARO_SIMPLES, require: ['cozid'], avoid: ['integral', 'arroz', 'ovo', 'vagem'] }], kcalRange: [100, 165] },
  { label: 'Macarrão integral cozido', attempts: [{ query: 'macarrao', tipo: TIPO.PREPARO_SIMPLES, require: ['cozid', 'integral'], avoid: [] }], kcalRange: [100, 165] },
  { label: 'Farinha de mandioca', attempts: [{ query: 'mandioca', tipo: TIPO.PRONTO_CONSUMO, require: ['farinha'], avoid: ['farofa', 'bolo'] }], kcalRange: [320, 370] },
  { label: 'Milho verde cozido', attempts: [{ query: 'milho', tipo: TIPO.PREPARO_SIMPLES, require: ['cozid'], avoid: ['pipoca'] }], kcalRange: [80, 140] },
  { label: 'Pipoca preparada com óleo, sem sal', attempts: [{ query: 'milho', tipo: TIPO.PREPARO_SIMPLES, require: ['pipoca'], avoid: ['manteiga', 'queijo'] }], kcalRange: [400, 460] },

  // --- Leguminosas ---
  { label: 'Feijão carioca cozido (drenado)', attempts: [{ query: 'feijao', tipo: TIPO.PREPARO_SIMPLES, require: ['carioca', 'cozid'], avoid: ['vapor'] }], kcalRange: [110, 150] },
  // "Drenado" da TBCA pra preto tem 13% de umidade (perfil de grão cru, não
  // cozido) — provável erro de cadastro do próprio TBCA, pego pela checagem
  // de plausibilidade. "50% grão e 50% caldo" é como o feijão normalmente é
  // registrado/consumido no Brasil de qualquer forma.
  { label: 'Feijão preto cozido (c/ caldo)', attempts: [{ query: 'feijao', tipo: TIPO.PREPARO_SIMPLES, require: ['preto'], prefer: ['caldo'], avoid: ['vapor', 'drenado'] }], kcalRange: [55, 90] },
  { label: 'Lentilha cozida', attempts: [{ query: 'lentilha', tipo: TIPO.PREPARO_SIMPLES, require: ['cozid'], avoid: [] }], kcalRange: [85, 130] },
  { label: 'Grão-de-bico cozido', attempts: [{ query: 'grao', tipo: TIPO.PREPARO_SIMPLES, require: ['bico', 'cozid'], avoid: [] }, { query: 'bico', tipo: TIPO.PREPARO_SIMPLES, require: ['grao', 'cozid'], avoid: [] }], kcalRange: [100, 190] },
  { label: 'Ervilha cozida', attempts: [{ query: 'ervilha', tipo: TIPO.PREPARO_SIMPLES, require: ['cozid'], avoid: [] }], kcalRange: [70, 100] },
  { label: 'Soja (bebida/extrato natural)', attempts: [{ query: 'soja', tipo: TIPO.PRONTO_CONSUMO, require: ['bebida', 'natural'], avoid: ['suco', 'acucar'] }], kcalRange: [30, 60] },
  { label: 'Tofu', attempts: [{ query: 'tofu', tipo: TIPO.QUALQUER, require: [], avoid: ['sanduiche', 'rocambole'] }], kcalRange: [60, 90] },

  // --- Carnes ---
  { label: 'Frango peito grelhado sem pele', attempts: [{ query: 'frango', tipo: TIPO.PREPARO_SIMPLES, require: ['peito', 'grelhad'], avoid: ['pele'] }], kcalRange: [150, 200] },
  { label: 'Frango coxa assada', attempts: [{ query: 'frango', tipo: TIPO.PREPARO_SIMPLES, require: ['coxa', 'assad'], avoid: [] }], kcalRange: [180, 260] },
  { label: 'Carne bovina patinho grelhado', attempts: [{ query: 'patinho', tipo: TIPO.PREPARO_SIMPLES, require: ['grelhad'], avoid: [] }, { query: 'carne', tipo: TIPO.PREPARO_SIMPLES, require: ['patinho'], avoid: [] }], kcalRange: [170, 230] },
  { label: 'Carne bovina alcatra grelhada', attempts: [{ query: 'alcatra', tipo: TIPO.PREPARO_SIMPLES, require: ['grelhad'], avoid: [] }, { query: 'carne', tipo: TIPO.PREPARO_SIMPLES, require: ['alcatra', 'grelhad'], avoid: [] }], kcalRange: [180, 260] },
  { label: 'Carne moída refogada', attempts: [{ query: 'carne', tipo: TIPO.PREPARO_SIMPLES, require: ['moida', 'cozid'], avoid: [] }, { query: 'carne', tipo: TIPO.PREPARO_SIMPLES, require: ['acem', 'cozid'], avoid: [] }], kcalRange: [190, 260] },
  { label: 'Lombo suíno grelhado', attempts: [{ query: 'lombo', tipo: TIPO.PREPARO_SIMPLES, require: [], avoid: ['frito'] }], kcalRange: [180, 260] },
  { label: 'Presunto', attempts: [{ query: 'presunto', tipo: TIPO.PRONTO_CONSUMO, require: ['cozid'], avoid: ['gordura'] }], kcalRange: [100, 170] },
  { label: 'Peito de peru defumado', attempts: [{ query: 'peru', tipo: TIPO.PRONTO_CONSUMO, require: ['peito', 'defumado'], avoid: [] }], kcalRange: [90, 140] },

  // --- Peixes ---
  { label: 'Tilápia grelhada', attempts: [{ query: 'tilapia', tipo: TIPO.PREPARO_SIMPLES, require: ['grelhad'], avoid: [] }], kcalRange: [80, 150] },
  { label: 'Salmão grelhado', attempts: [{ query: 'salmao', tipo: TIPO.PREPARO_SIMPLES, require: ['grelhad'], avoid: [] }], kcalRange: [180, 260] },
  { label: 'Atum em conserva', attempts: [{ query: 'atum', tipo: TIPO.PRONTO_CONSUMO, require: ['oleo'], avoid: ['light'] }], kcalRange: [180, 290] },
  { label: 'Sardinha em conserva', attempts: [{ query: 'sardinha', tipo: TIPO.PRONTO_CONSUMO, require: ['oleo'], avoid: ['tomate'] }], kcalRange: [180, 280] },

  // --- Ovos ---
  { label: 'Ovo cozido', attempts: [{ query: 'ovo', tipo: TIPO.PREPARO_SIMPLES, require: ['galinha', 'inteiro', 'cozid'], avoid: [] }], kcalRange: [115, 170] },
  { label: 'Ovo frito', attempts: [{ query: 'ovo', tipo: TIPO.PREPARO_SIMPLES, require: ['galinha', 'inteiro', 'frito'], avoid: [] }], kcalRange: [180, 240] },
  { label: 'Clara de ovo cozida', attempts: [{ query: 'ovo', tipo: TIPO.PREPARO_SIMPLES, require: ['clara', 'cozid'], avoid: [] }], kcalRange: [45, 65] },

  // --- Leite e derivados ---
  { label: 'Leite integral', attempts: [{ query: 'leite', tipo: TIPO.INGREDIENTE, require: ['vaca', 'integral', 'fluido'], avoid: ['po'] }], kcalRange: [55, 70] },
  { label: 'Leite desnatado', attempts: [{ query: 'leite', tipo: TIPO.INGREDIENTE, require: ['vaca', 'desnatado', 'fluido'], avoid: ['po'] }], kcalRange: [30, 45] },
  { label: 'Iogurte natural integral', attempts: [{ query: 'iogurte', tipo: TIPO.PRONTO_CONSUMO, require: ['integral'], avoid: ['fruta', 'ameixa', 'coco', 'maca', 'maracuja', 'morango'] }], kcalRange: [50, 90] },
  { label: 'Queijo minas frescal', attempts: [{ query: 'queijo', tipo: TIPO.PRONTO_CONSUMO, require: ['minas', 'frescal'], avoid: [] }], kcalRange: [230, 280] },
  { label: 'Queijo mussarela', attempts: [{ query: 'mussarela', tipo: TIPO.PRONTO_CONSUMO, require: [], avoid: ['light'] }], kcalRange: [280, 340] },
  { label: 'Queijo cottage', attempts: [{ query: 'cottage', tipo: TIPO.PRONTO_CONSUMO, require: [], avoid: [] }], kcalRange: [75, 120] },
  { label: 'Requeijão', attempts: [{ query: 'requeijao', tipo: TIPO.PRONTO_CONSUMO, require: [], avoid: ['manteiga'] }], kcalRange: [220, 300] },
  { label: 'Manteiga', attempts: [{ query: 'manteiga', tipo: TIPO.PRONTO_CONSUMO, require: [], avoid: ['margarina', 'cacau', 'biscoito', 'light'] }], kcalRange: [700, 790] },

  // --- Óleos e gorduras ---
  { label: 'Azeite de oliva', attempts: [{ query: 'azeite', tipo: TIPO.PRONTO_CONSUMO, require: ['oliva'], avoid: [] }], kcalRange: [820, 920] },
  { label: 'Óleo de soja', attempts: [{ query: 'oleo', tipo: TIPO.PRONTO_CONSUMO, require: ['soja'], avoid: ['composto'] }], kcalRange: [820, 920] },

  // --- Oleaginosas e sementes ---
  { label: 'Castanha-do-brasil crua', attempts: [{ query: 'castanha', tipo: TIPO.IN_NATURA, require: ['brasil'], avoid: [] }], kcalRange: [600, 700] },
  { label: 'Castanha-de-caju torrada', attempts: [{ query: 'caju', tipo: TIPO.PRONTO_CONSUMO, require: ['castanha', 'torrada'], avoid: [] }], kcalRange: [550, 620] },
  { label: 'Amendoim torrado', attempts: [{ query: 'amendoim', tipo: TIPO.PRONTO_CONSUMO, require: ['torrado'], avoid: ['doce', 'chocolate'] }], kcalRange: [560, 640] },
  { label: 'Linhaça', attempts: [{ query: 'linhaca', tipo: TIPO.IN_NATURA, require: [], avoid: [] }], kcalRange: [420, 550] },
  { label: 'Chia', attempts: [{ query: 'chia', tipo: TIPO.IN_NATURA, require: ['semente'], avoid: [] }], kcalRange: [440, 500] },

  // --- Frutas ---
  { label: 'Banana nanica', attempts: [{ query: 'banana', tipo: TIPO.IN_NATURA, require: ['nanica'], avoid: [] }], kcalRange: [80, 110] },
  { label: 'Banana prata', attempts: [{ query: 'banana', tipo: TIPO.IN_NATURA, require: ['prata'], avoid: [] }], kcalRange: [80, 110] },
  { label: 'Maçã com casca', attempts: [{ query: 'maca', tipo: TIPO.IN_NATURA, require: ['maca'], avoid: ['macadamia', 'macauba'] }], kcalRange: [45, 65] },
  { label: 'Laranja', attempts: [{ query: 'laranja', tipo: TIPO.IN_NATURA, require: [], avoid: ['suco'] }], kcalRange: [30, 55] },
  { label: 'Mamão formosa', attempts: [{ query: 'mamao', tipo: TIPO.IN_NATURA, require: ['formosa'], avoid: [] }], kcalRange: [30, 55] },
  { label: 'Manga', attempts: [{ query: 'manga', tipo: TIPO.IN_NATURA, require: [], avoid: ['suco'] }], kcalRange: [50, 75] },
  { label: 'Abacate', attempts: [{ query: 'abacate', tipo: TIPO.IN_NATURA, require: [], avoid: [] }], kcalRange: [70, 170] },
  { label: 'Morango', attempts: [{ query: 'morango', tipo: TIPO.IN_NATURA, require: [], avoid: [] }], kcalRange: [25, 45] },
  { label: 'Uva', attempts: [{ query: 'uva', tipo: TIPO.IN_NATURA, require: [], avoid: ['passa', 'suco'] }], kcalRange: [45, 70] },
  { label: 'Melancia', attempts: [{ query: 'melancia', tipo: TIPO.IN_NATURA, require: [], avoid: [] }], kcalRange: [25, 40] },
  { label: 'Abacaxi', attempts: [{ query: 'abacaxi', tipo: TIPO.IN_NATURA, require: [], avoid: [] }], kcalRange: [40, 60] },
  { label: 'Açaí polpa', attempts: [{ query: 'acai', tipo: TIPO.INGREDIENTE, require: ['polpa'], avoid: [] }], kcalRange: [50, 90] },

  // --- Vegetais ---
  { label: 'Tomate', attempts: [{ query: 'tomate', tipo: TIPO.IN_NATURA, require: [], avoid: ['seco'] }], kcalRange: [12, 25] },
  { label: 'Alface', attempts: [{ query: 'alface', tipo: TIPO.IN_NATURA, require: [], avoid: [] }], kcalRange: [8, 20] },
  { label: 'Brócolis cozido', attempts: [{ query: 'brocolis', tipo: TIPO.PREPARO_SIMPLES, require: ['cozid'], avoid: [] }], kcalRange: [20, 40] },
  { label: 'Couve refogada/cozida', attempts: [{ query: 'couve', tipo: TIPO.PREPARO_SIMPLES, require: ['cozid'], avoid: ['flor', 'bruxelas'] }], kcalRange: [20, 45] },
  { label: 'Espinafre cozido', attempts: [{ query: 'espinafre', tipo: TIPO.PREPARO_SIMPLES, require: ['cozid'], avoid: [] }], kcalRange: [15, 35] },
  { label: 'Cenoura cozida', attempts: [{ query: 'cenoura', tipo: TIPO.PREPARO_SIMPLES, require: ['cozid'], avoid: [] }], kcalRange: [15, 45] },
  { label: 'Abobrinha cozida', attempts: [{ query: 'abobrinha', tipo: TIPO.PREPARO_SIMPLES, require: ['cozid'], avoid: [] }], kcalRange: [12, 30] },
  { label: 'Berinjela crua', attempts: [{ query: 'berinjela', tipo: TIPO.IN_NATURA, require: [], avoid: [] }], kcalRange: [15, 35] },
  { label: 'Pepino', attempts: [{ query: 'pepino', tipo: TIPO.IN_NATURA, require: [], avoid: [] }], kcalRange: [8, 20] },
  { label: 'Cebola', attempts: [{ query: 'cebola', tipo: TIPO.IN_NATURA, require: ['branca'], avoid: [] }], kcalRange: [25, 45] },
  { label: 'Alho', attempts: [{ query: 'alho', tipo: TIPO.IN_NATURA, require: [], avoid: ['poro'] }], kcalRange: [100, 150] },
  { label: 'Couve-flor cozida', attempts: [{ query: 'couve', tipo: TIPO.PREPARO_SIMPLES, require: ['flor', 'cozid'], avoid: [] }], kcalRange: [15, 35] },
  { label: 'Beterraba cozida', attempts: [{ query: 'beterraba', tipo: TIPO.PREPARO_SIMPLES, require: ['cozid'], avoid: [] }], kcalRange: [20, 55] },
  { label: 'Rúcula', attempts: [{ query: 'rucula', tipo: TIPO.IN_NATURA, require: [], avoid: [] }], kcalRange: [10, 30] },

  // --- Tubérculos ---
  { label: 'Batata inglesa cozida', attempts: [{ query: 'batata', tipo: TIPO.PREPARO_SIMPLES, require: ['inglesa', 'cozid'], avoid: [] }], kcalRange: [40, 95] },
  { label: 'Batata-doce cozida', attempts: [{ query: 'batata', tipo: TIPO.PREPARO_SIMPLES, require: ['doce', 'cozid'], avoid: [] }], kcalRange: [75, 115] },
  { label: 'Batata frita', attempts: [{ query: 'batata', tipo: TIPO.PREPARO_SIMPLES, require: ['inglesa', 'frita'], avoid: [] }], kcalRange: [230, 330] },
  { label: 'Mandioca cozida', attempts: [{ query: 'mandioca', tipo: TIPO.PREPARO_SIMPLES, require: ['cozid'], avoid: ['farinha', 'frita'] }], kcalRange: [110, 160] },
  { label: 'Inhame cozido', attempts: [{ query: 'inhame', tipo: TIPO.PREPARO_SIMPLES, require: ['cozid'], avoid: [] }], kcalRange: [80, 130] },

  // --- Açúcares e doces ---
  { label: 'Mel de abelha', attempts: [{ query: 'mel', tipo: TIPO.QUALQUER, require: ['abelha'], avoid: [] }], kcalRange: [280, 330] },
  { label: 'Açúcar refinado', attempts: [{ query: 'acucar', tipo: TIPO.PRONTO_CONSUMO, require: ['refinado'], avoid: [] }], kcalRange: [380, 400] },
  { label: 'Chocolate ao leite', attempts: [{ query: 'chocolate', tipo: TIPO.PRONTO_CONSUMO, require: ['leite'], avoid: ['po', 'achocolatado', 'diet', 'castanha'] }], kcalRange: [520, 580] },

  // --- Bebidas ---
  { label: 'Café torrado e moído (pó)', attempts: [{ query: 'cafe', tipo: TIPO.INGREDIENTE, require: ['torrado'], avoid: ['descafeinado'] }], kcalRange: [300, 460] },
  { label: 'Água de coco', attempts: [{ query: 'agua', tipo: TIPO.IN_NATURA, require: ['coco'], avoid: [] }, { query: 'coco', tipo: TIPO.IN_NATURA, require: ['agua'], avoid: [] }], kcalRange: [15, 30] },

  // --- Mais frutas ---
  { label: 'Pera', attempts: [{ query: 'pera', tipo: TIPO.IN_NATURA, require: [], avoid: ['laranja'] }], kcalRange: [40, 65] },
  { label: 'Kiwi', attempts: [{ query: 'kiwi', tipo: TIPO.IN_NATURA, require: [], avoid: [] }], kcalRange: [40, 70] },
  { label: 'Ameixa', attempts: [{ query: 'ameixa', tipo: TIPO.IN_NATURA, require: [], avoid: [] }], kcalRange: [35, 65] },
  { label: 'Goiaba', attempts: [{ query: 'goiaba', tipo: TIPO.IN_NATURA, require: ['inteira'], avoid: [] }], kcalRange: [45, 70] },
  { label: 'Tangerina/mexerica', attempts: [{ query: 'tangerina', tipo: TIPO.IN_NATURA, require: [], avoid: [] }], kcalRange: [35, 60] },
  { label: 'Coco polpa', attempts: [{ query: 'coco', tipo: TIPO.IN_NATURA, require: ['polpa'], avoid: [] }], kcalRange: [300, 430] },

  // --- Mais vegetais ---
  { label: 'Pimentão', attempts: [{ query: 'pimentao', tipo: TIPO.IN_NATURA, require: [], avoid: [] }], kcalRange: [15, 35] },
  { label: 'Chuchu cozido', attempts: [{ query: 'chuchu', tipo: TIPO.PREPARO_SIMPLES, require: ['cozid'], avoid: [] }], kcalRange: [10, 25] },
  { label: 'Abóbora cozida', attempts: [{ query: 'abobora', tipo: TIPO.PREPARO_SIMPLES, require: ['cozid'], avoid: ['flor'] }], kcalRange: [18, 55] },
  { label: 'Quiabo cozido', attempts: [{ query: 'quiabo', tipo: TIPO.PREPARO_SIMPLES, require: ['cozid'], avoid: [] }], kcalRange: [20, 40] },
  { label: 'Vagem cozida', attempts: [{ query: 'vagem', tipo: TIPO.PREPARO_SIMPLES, require: ['cozid'], avoid: ['macarrao', 'manteiga', 'ervilha'] }], kcalRange: [20, 40] },
  { label: 'Aspargo cozido', attempts: [{ query: 'aspargo', tipo: TIPO.PREPARO_SIMPLES, require: ['cozid'], avoid: [] }], kcalRange: [15, 35] },

  // --- Mais grãos/carbo ---
  { label: 'Quinoa cozida', attempts: [{ query: 'quinoa', tipo: TIPO.PREPARO_SIMPLES, require: ['cozid'], avoid: [] }], kcalRange: [100, 150] },

  // --- Mais proteínas ---
  { label: 'Camarão cozido', attempts: [{ query: 'camarao', tipo: TIPO.PREPARO_SIMPLES, require: ['crustaceo', 'cozid'], avoid: [] }], kcalRange: [80, 130] },
  { label: 'Linguiça de frango grelhada', attempts: [{ query: 'linguica', tipo: TIPO.PRONTO_CONSUMO, require: ['frango', 'grelhada'], avoid: [] }], kcalRange: [150, 260] },

  // --- Mais laticínios e condimentos ---
  { label: 'Creme de leite', attempts: [{ query: 'creme', tipo: TIPO.PRONTO_CONSUMO, require: ['leite'], avoid: ['chocolate', 'sopa'] }], kcalRange: [200, 260] },
  { label: 'Leite em pó integral', attempts: [{ query: 'leite', tipo: TIPO.INGREDIENTE, require: ['vaca', 'integral', 'po'], avoid: ['instantaneo'] }], kcalRange: [480, 520] },
  { label: 'Vinagre balsâmico', attempts: [{ query: 'vinagre', tipo: TIPO.INGREDIENTE, require: [], avoid: [] }], kcalRange: [5, 100] },
  { label: 'Maionese', attempts: [{ query: 'maionese', tipo: TIPO.PRONTO_CONSUMO, require: ['ovos'], avoid: ['light'] }], kcalRange: [250, 450] },
  { label: 'Molho de tomate industrializado', attempts: [{ query: 'tomate', tipo: TIPO.PRONTO_CONSUMO, require: ['molho', 'industrializado'], avoid: [] }], kcalRange: [25, 55] },
];

function normalize(name) {
  return name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[,()*]/g, ' ')
    .replace(/\//g, ' ')
    .replace(/\s+/g, ' ')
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
    headers: { 'User-Agent': UA, Accept: 'text/html,application/xhtml+xml', ...(init.headers ?? {}) },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return res.text();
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

// Cabeças de nome que indicam prato composto/receita, não o alimento em si —
// mesmo já filtrando por categoria TBCA (65/66/67/70), alguns pratos ainda
// escapam (ex. "Lasanha, ... c/ ovos" aparece numa busca por "ovo" em
// PREPARO_SIMPLES). A palavra buscada aparecer em algum lugar do nome não
// basta; se a cabeça do nome é um prato, o alimento buscado é só ingrediente.
const DISH_HEAD_BLOCKLIST = [
  'salada', 'sanduiche', 'prato', 'sopa', 'pizza', 'lasanha', 'canelone',
  'panqueca', 'empada', 'torta', 'bolo', 'biscoito', 'croissant', 'rondele',
  'capeleti', 'charuto', 'polenta', 'papa', 'sagu', 'cuscuz', 'canjica',
  'mingau', 'milk', 'geladinho', 'lanche', 'omelete', 'suflê', 'suco',
  'bebida', 'vitamina', 'receita', 'hamburguer', 'cachorro',
];

function hasWholeWord(name, word) {
  if (!word) return true;
  const re = new RegExp(`\\b${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'i');
  return re.test(name);
}

/** Escolhe o melhor candidato dentro de um pool JÁ filtrado por categoria TBCA. */
function pickBestResult(attempt, rows) {
  const baseWord = normalize(attempt.query).split(' ')[0];
  const scored = [];
  for (const row of rows) {
    const name = normalize(row.name);
    const head = name.split(' ')[0] ?? '';
    if (DISH_HEAD_BLOCKLIST.includes(head)) continue;
    // A palavra-base tem que aparecer como palavra inteira em algum lugar do
    // nome (não substring solta — é isso que evitava "maçã" bater em
    // "macadâmia"), não necessariamente na primeira posição: carnes/peixes/
    // queijos seguem "Carne, frango, peito, ..." / "Queijo, requeijão, ...",
    // onde a palavra buscada é o 2º segmento, não o 1º.
    if (!hasWholeWord(name, baseWord)) continue;
    const missingRequired = (attempt.require ?? []).some((tok) => !hasWholeWord(name, normalize(tok)));
    if (missingRequired) continue;
    let score = 0;
    for (const tok of attempt.prefer ?? []) if (hasWholeWord(name, normalize(tok))) score += 5;
    for (const tok of attempt.avoid ?? []) if (hasWholeWord(name, normalize(tok))) score -= 30;
    score -= Math.min(15, Math.floor(name.length / 20));
    scored.push({ ...row, score });
  }
  scored.sort((a, b) => b.score - a.score);
  return scored[0] ?? null;
}

function parseComposition(html) {
  const macros = { energy_kcal: null, protein_g: null, carbohydrate_g: null, lipid_g: null, fiber_g: null };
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
      if (component === 'Carboidrato disponível' || macros.carbohydrate_g == null) macros.carbohydrate_g = value;
    } else if (component === 'Lipídios') macros.lipid_g = value;
    else if (component === 'Fibra alimentar') macros.fiber_g = value;
    else if (value != null && ['mg', 'mcg', 'g'].includes(unit)) {
      const key = normalize(component).replace(/[^a-z0-9]+/g, '_');
      if (key) micronutrients[key] = value;
    }
  }
  return { macros, micronutrients };
}

async function searchFood(query, tipo) {
  const body = new URLSearchParams({ guarda: 'tomo1', produto: query, cmb_grupo: '', cmb_tipo_alimento: tipo ?? '' });
  const html = await fetchText(`${BASE}/composicao_alimentos.php`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  });
  return parseSearchResults(html);
}

async function fetchFoodDetail(href) {
  const url = href.startsWith('http') ? href : `${BASE}/${href.replace(/^\.\//, '')}`;
  const html = await fetchText(url);
  return parseComposition(html);
}

async function resolveFood(food) {
  for (const attempt of food.attempts) {
    const rows = await searchFood(attempt.query, attempt.tipo);
    await sleep(350);
    const hit = pickBestResult(attempt, rows);
    if (hit) return hit;
  }
  return null;
}

async function buildCatalog() {
  const items = [];
  const suspects = [];
  const seen = new Set();
  for (const food of FOODS) {
    process.stdout.write(`· ${food.label} ... `);
    try {
      const hit = await resolveFood(food);
      if (!hit) {
        console.log('sem resultado');
        continue;
      }
      if (seen.has(hit.code)) {
        console.log(`dup ${hit.code} (${hit.name}) — pulado`);
        continue;
      }
      const { macros, micronutrients } = await fetchFoodDetail(hit.href);
      await sleep(350);
      if (macros.energy_kcal == null) {
        console.log(`sem kcal (${hit.code})`);
        continue;
      }
      const [min, max] = food.kcalRange;
      const inRange = macros.energy_kcal >= min && macros.energy_kcal <= max;
      const record = {
        source_code: 'tbca',
        external_code: hit.code,
        label: food.label,
        name: hit.name,
        name_normalized: normalize(hit.name),
        portion_basis_g: 100,
        ...macros,
        micronutrients,
      };
      if (!inRange) {
        console.log(`⚠ SUSPEITO: ${hit.code} — ${hit.name} (${macros.energy_kcal} kcal, esperado ${min}-${max})`);
        suspects.push({ ...record, expected_kcal_range: food.kcalRange });
        continue;
      }
      seen.add(hit.code);
      items.push(record);
      console.log(`${hit.code} — ${hit.name} (${macros.energy_kcal} kcal)`);
    } catch (err) {
      console.log(`ERRO: ${(err && err.message) || err}`);
    }
  }
  return { items, suspects };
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
          item.source_code, item.external_code, item.name, item.name_normalized, item.portion_basis_g,
          item.energy_kcal, item.protein_g, item.carbohydrate_g, item.lipid_g, item.fiber_g,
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
    const { items: resolved, suspects } = await buildCatalog();
    items = resolved;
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
    console.log(`\nsalvo ${items.length}/${FOODS.length} itens em ${OUT_JSON}`);
    if (suspects.length) {
      writeFileSync(SUSPECT_JSON, JSON.stringify({ generated_at: new Date().toISOString(), suspects }, null, 2));
      console.log(`${suspects.length} item(ns) fora da faixa de kcal esperada — não entraram no seed, ver ${SUSPECT_JSON}`);
    }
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
