import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import type { ReportData } from './report-data.js';

/**
 * Relatório de progresso — 6 páginas (cadia-refactor.md §12), em HTML/CSS
 * renderizado para PDF por lib/pdf-from-html.ts (Puppeteer). HTML/CSS em vez
 * de desenho manual de PDF: muito mais fácil de manter um layout rico, e o
 * PDF final continua chegando pronto no chat — nada muda pra quem usa o bot.
 */

const BRAND_BLUE = '#2a6ebb';
const BRAND_GREEN = '#2e845e';
const BRAND_AMBER = '#e8b83c';
const BRAND_RED = '#c44242';
const INK = '#1f2937';
const MUTED = '#6b7280';
const LINE = '#e5e7eb';
const CARD_BG = '#f8fafc';

function loadLogoDataUri(): string | null {
  const candidates = [
    join(process.cwd(), 'apps/server/assets/cadia-logo.png'),
    fileURLToPath(new URL('../../assets/cadia-logo.png', import.meta.url)),
  ];
  const path = candidates.find((candidate) => existsSync(candidate));
  if (!path) return null;
  try {
    return `data:image/png;base64,${readFileSync(path).toString('base64')}`;
  } catch {
    return null;
  }
}

function esc(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function fmtKg(value: number | null): string {
  return value === null ? '—' : `${value.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} kg`;
}

function fmtPct(value: number | null): string {
  return value === null ? '—' : `${value.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`;
}

function fmtDate(date: Date): string {
  return date.toLocaleDateString('pt-BR', { day: '2-digit', month: 'long', year: 'numeric' });
}

function statCard(label: string, value: string, accent?: string): string {
  return `<div class="stat"><div class="stat-label">${esc(label)}</div><div class="stat-value"${accent ? ` style="color:${accent}"` : ''}>${esc(value)}</div></div>`;
}

function confidenceLabel(level: 'low' | 'medium' | 'high'): string {
  return level === 'high' ? 'Alta' : level === 'medium' ? 'Média' : 'Baixa';
}

/**
 * Peso e composição corporal num único gráfico (Etapa 3,
 * PLANO_MELHORIAS_UX_TRACKING.md): barra por registro com o peso total como
 * rótulo, empilhada em massa gorda/massa livre de gordura quando há dobra
 * cutânea próxima o bastante pra estimar (senão fica uma barra sólida), e uma
 * linha conectando o topo de cada barra — a curva de evolução do peso total.
 * SVG cru em vez de lib de gráficos: o relatório já não usa nenhuma, e um
 * gráfico deste tamanho não justifica a dependência.
 */
function weightCompositionChart(points: ReportData['page2']['points']): string {
  if (points.length === 0) return '<p class="muted">Sem registros de peso suficientes para o gráfico.</p>';

  const width = 720;
  const height = 260;
  const marginTop = 34;
  const marginBottom = 28;
  const marginX = 16;
  const plotWidth = width - marginX * 2;
  const plotHeight = height - marginTop - marginBottom;

  const weights = points.map((p) => p.weightKg);
  const min = Math.min(...weights);
  const max = Math.max(...weights);
  const span = Math.max(max - min, 1);
  // Eixo começa um pouco abaixo do mínimo pra a barra mais baixa não colar no eixo.
  const axisMin = min - span * 0.15;
  const axisMax = max + span * 0.05;
  const axisSpan = axisMax - axisMin;

  const n = points.length;
  const slot = plotWidth / n;
  const barWidth = Math.min(slot * 0.5, 46);
  const yBase = marginTop + plotHeight;

  const yFor = (kg: number) => marginTop + plotHeight - ((kg - axisMin) / axisSpan) * plotHeight;
  const xCenterFor = (i: number) => marginX + slot * i + slot / 2;

  const bars = points.map((point, i) => {
    const xCenter = xCenterFor(i);
    const x = xCenter - barWidth / 2;
    const yTop = yFor(point.weightKg);
    const totalHeight = yBase - yTop;

    const barSvg = point.fatMassKg !== null && point.leanMassKg !== null && point.weightKg > 0
      ? (() => {
        const fatHeight = totalHeight * (point.fatMassKg! / point.weightKg);
        const leanHeight = totalHeight - fatHeight;
        return `<rect x="${x.toFixed(1)}" y="${(yTop + fatHeight).toFixed(1)}" width="${barWidth.toFixed(1)}" height="${leanHeight.toFixed(1)}" fill="${BRAND_RED}" rx="2" />` +
          `<rect x="${x.toFixed(1)}" y="${yTop.toFixed(1)}" width="${barWidth.toFixed(1)}" height="${fatHeight.toFixed(1)}" fill="${BRAND_AMBER}" rx="2" />`;
      })()
      : `<rect x="${x.toFixed(1)}" y="${yTop.toFixed(1)}" width="${barWidth.toFixed(1)}" height="${totalHeight.toFixed(1)}" fill="${BRAND_BLUE}" rx="2" />`;

    return `${barSvg}
      <text x="${xCenter.toFixed(1)}" y="${(yTop - 8).toFixed(1)}" text-anchor="middle" font-size="11" font-weight="700" fill="${INK}">${point.weightKg.toFixed(1)} kg</text>
      <text x="${xCenter.toFixed(1)}" y="${(yBase + 16).toFixed(1)}" text-anchor="middle" font-size="9" fill="${MUTED}">${esc(point.label)}</text>`;
  }).join('');

  const linePoints = points.map((point, i) => `${xCenterFor(i).toFixed(1)},${yFor(point.weightKg).toFixed(1)}`).join(' ');
  const dots = points.map((point, i) =>
    `<circle cx="${xCenterFor(i).toFixed(1)}" cy="${yFor(point.weightKg).toFixed(1)}" r="3" fill="${BRAND_BLUE}" stroke="#fff" stroke-width="1.5" />`,
  ).join('');

  const legend = points.some((p) => p.fatMassKg !== null)
    ? `<div class="legend"><span class="dot" style="background:${BRAND_AMBER}"></span> Massa gorda <span class="dot" style="background:${BRAND_RED}"></span> Massa livre de gordura</div>`
    : '';

  return `<svg viewBox="0 0 ${width} ${height}" class="composition-chart" xmlns="http://www.w3.org/2000/svg">
      <line x1="${marginX}" y1="${yBase}" x2="${width - marginX}" y2="${yBase}" stroke="${LINE}" stroke-width="1" />
      ${bars}
      <polyline points="${linePoints}" fill="none" stroke="${BRAND_BLUE}" stroke-width="2" />
      ${dots}
    </svg>
    ${legend}`;
}

function weeksTable(weeks: ReportData['page4']['weeks']): string {
  if (weeks.length === 0) return '<p class="muted">Sem semanas com dados suficientes no período.</p>';
  const rows = weeks.map((week) => `<tr>
    <td>${esc(week.weekLabel)}</td>
    <td>${fmtPct(week.adherencePct)}</td>
    <td>${week.daysRegistered}/7</td>
    <td>${week.recoveredAfterGap ? '💪 Sim' : '—'}</td>
  </tr>`).join('');
  return `<table class="table">
    <thead><tr><th>Semana</th><th>Aderência</th><th>Dias registrados</th><th>Recuperação</th></tr></thead>
    <tbody>${rows}</tbody>
  </table>`;
}

const TOTAL_PAGES = 5;

function page(n: number, title: string, body: string): string {
  return `<section class="page">
    <header class="page-header"><span class="page-title">${esc(title)}</span><span class="page-number">Página ${n}/${TOTAL_PAGES}</span></header>
    <div class="page-body">${body}</div>
  </section>`;
}

function fmtIndicator(value: number | null, unit: string): string {
  return value === null ? '—' : `${value.toLocaleString('pt-BR', { maximumFractionDigits: unit === '' ? 2 : 0 })}${unit}`;
}

export function buildReportHtml(data: ReportData): string {
  const logo = loadLogoDataUri();
  const logoImg = logo ? `<img src="${logo}" class="logo" alt="Cadia" />` : '';
  const student = data.studentName ?? 'Aluno';

  const page1Body = `
    <div class="hero">
      ${logoImg}
      <div>
        <div class="hero-name">${esc(student)}</div>
        <div class="muted">Relatório de progresso — ${esc(data.rangeLabel)} · gerado em ${fmtDate(data.generatedAt)}</div>
      </div>
    </div>
    <div class="stat-grid">
      ${statCard('Objetivo', data.page1.goal ?? '—')}
      ${statCard('Estratégia atual', data.page1.strategyTitle ?? 'Sem estratégia ativa')}
      ${statCard('Peso inicial', fmtKg(data.page1.initialWeightKg))}
      ${statCard('Peso atual', fmtKg(data.page1.currentWeightKg))}
      ${statCard('Mudança no período', data.page1.weightChangeKg === null ? '—' : `${data.page1.weightChangeKg > 0 ? '+' : ''}${data.page1.weightChangeKg.toFixed(1)} kg`, data.page1.weightChangeKg !== null && data.page1.weightChangeKg < 0 ? BRAND_GREEN : undefined)}
      ${statCard('Aderência', fmtPct(data.page1.adherencePct))}
      ${statCard('Dias registrados', String(data.page1.daysRegistered))}
    </div>
    <div class="callout callout-good">
      <div class="callout-title">✅ Principal avanço</div>
      <div>${esc(data.page1.mainProgress ?? 'Ainda não há dado suficiente para destacar um avanço — continue registrando.')}</div>
    </div>
    <div class="callout callout-warn">
      <div class="callout-title">⚠️ Principal barreira</div>
      <div>${esc(data.page1.mainBarrier ?? 'Nenhuma barreira recorrente identificada no período.')}</div>
    </div>
    <div class="stat-grid-title">Indicadores calculados</div>
    <div class="stat-grid">
      ${statCard('TMB (taxa metabólica basal)', fmtIndicator(data.page1.indicators.bmrKcal, ' kcal/dia'))}
      ${statCard('Gasto calórico total (TDEE)', fmtIndicator(data.page1.indicators.tdeeKcal, ' kcal/dia'))}
      ${statCard('IMC', data.page1.indicators.bmi === null ? '—' : `${fmtIndicator(data.page1.indicators.bmi, '')} (${data.page1.indicators.bmiBand})`)}
      ${statCard('RCQ (cintura/quadril)', data.page1.indicators.whr === null ? '—' : `${data.page1.indicators.whr.toFixed(2)} (${data.page1.indicators.whrBand})`)}
    </div>
    <p class="muted small">Indicadores calculados a partir dos seus dados registrados (peso, altura, idade, sexo, cintura, quadril) — contexto, não diagnóstico.</p>
  `;

  const page2Body = `
    ${weightCompositionChart(data.page2.points)}
    <div class="stat-grid">
      ${statCard('Peso inicial', fmtKg(data.page2.summary.initialKg))}
      ${statCard('Peso atual', fmtKg(data.page2.summary.currentKg))}
      ${statCard('Mínima', fmtKg(data.page2.summary.minimumKg))}
      ${statCard('Máxima', fmtKg(data.page2.summary.maximumKg))}
      ${statCard('Média', fmtKg(data.page2.summary.averageKg))}
      ${statCard('Percentual de gordura', fmtPct(data.page2.bodyFatPct))}
    </div>
    <p class="muted small">Origem do percentual de gordura: ${esc(data.page2.bodyFatSource ?? '—')}${data.page2.bodyFatSource ? ' — dobras cutâneas são medição; avaliação por foto é estimativa visual da IA.' : ''} Nenhuma das duas substitui exame clínico (bioimpedância, DEXA).</p>
    <div class="quality">
      <strong>Qualidade dos registros:</strong> confiança ${confidenceLabel(data.page2.dataQuality.confidence).toLowerCase()}
      ${data.page2.dataQuality.coveragePct !== null ? ` · cobertura de ${data.page2.dataQuality.coveragePct}% do período` : ''}
      ${data.page2.dataQuality.warnings.length ? `<ul>${data.page2.dataQuality.warnings.map((w) => `<li>${esc(w)}</li>`).join('')}</ul>` : ''}
    </div>
  `;

  const page3Body = `
    <div class="stat-grid">
      ${data.page3.current.map((m) => statCard(m.label, m.value)).join('')}
    </div>
    ${data.page3.changes.length ? `<table class="table">
      <thead><tr><th>Medida</th><th>Inicial</th><th>Atual</th><th>Diferença</th></tr></thead>
      <tbody>${data.page3.changes.map((c) => `<tr>
        <td>${esc(c.label)}</td>
        <td>${c.initial ?? '—'} ${c.unit}</td>
        <td>${c.current ?? '—'} ${c.unit}</td>
        <td${c.change !== null && c.change < 0 ? ` style="color:${BRAND_GREEN}"` : ''}>${c.change === null ? '—' : `${c.change > 0 ? '+' : ''}${c.change} ${c.unit}`}</td>
      </tr>`).join('')}</tbody>
    </table>` : '<p class="muted">Sem histórico suficiente para comparar medidas ainda.</p>'}
  `;

  const page4Body = `
    ${weeksTable(data.page4.weeks)}
    <div class="stat-grid">
      ${statCard('Área mais consistente', data.page4.mostConsistentArea ?? '—')}
      ${statCard('Dia mais difícil', data.page4.hardestWeekday ?? '—')}
      ${statCard('Recuperações após falha', String(data.page4.recoveryCount))}
    </div>
    ${data.page4.mealSlots?.length ? `<div class="stat-grid-title">Aderência por refeição</div>
    <table class="table">
      <thead><tr><th>Refeição</th><th>Dias registrados</th><th>Conforme o plano</th></tr></thead>
      <tbody>${data.page4.mealSlots.map((s) => `<tr>
        <td>${esc(s.mealName)}</td>
        <td>${s.loggedDays}</td>
        <td>${s.asPlannedPct === null ? '—' : `${s.asPlannedPct}%`}</td>
      </tr>`).join('')}</tbody>
    </table>` : ''}
    <div class="callout callout-warn">
      <div class="callout-title">Barreiras recorrentes</div>
      ${data.page4.recurringBarriers.length
        ? `<ul>${data.page4.recurringBarriers.map((b) => `<li>${esc(b.label)} — ${b.count}×</li>`).join('')}</ul>`
        : '<div>Nenhuma barreira recorrente identificada.</div>'}
    </div>
  `;

  const page5Body = `
    <div class="callout callout-good">
      <div class="callout-title">✅ O que funcionou</div>
      <div>${esc(data.page5.whatWorked ?? 'Ainda não há um padrão claro — siga registrando para identificarmos.')}</div>
    </div>
    <div class="callout callout-warn">
      <div class="callout-title">⚠️ O que dificultou</div>
      <div>${esc(data.page5.whatHindered ?? 'Nenhuma dificuldade recorrente identificada.')}</div>
    </div>
    <div class="callout callout-info">
      <div class="callout-title">🎯 Prioridade da próxima semana</div>
      <div>${esc(data.page5.nextPriority)}</div>
    </div>
    <div class="callout callout-info">
      <div class="callout-title">🤝 Compromisso escolhido</div>
      <div>${esc(data.page5.commitment)}</div>
    </div>
    <p class="muted">${data.page5.reviewDate ? `Próxima revisão: ${esc(data.page5.reviewDate)}` : ''}</p>
  `;

  const notesBlock = data.notes.length
    ? `<div class="notes"><strong>Observações registradas no período:</strong><ul>${data.notes.map((n) => `<li>${esc(n)}</li>`).join('')}</ul></div>`
    : '';

  return `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8" />
<title>Relatório de progresso — ${esc(student)}</title>
<style>
  @page { size: A4; margin: 0; }
  * { box-sizing: border-box; }
  body { margin: 0; font-family: -apple-system, 'Segoe UI', Helvetica, Arial, sans-serif; color: ${INK}; }
  .page { width: 210mm; height: 297mm; padding: 16mm 14mm; page-break-after: always; display: flex; flex-direction: column; }
  .page:last-child { page-break-after: avoid; }
  .page-header { display: flex; justify-content: space-between; align-items: baseline; border-bottom: 2px solid ${BRAND_BLUE}; padding-bottom: 8px; margin-bottom: 16px; }
  .page-title { font-size: 20px; font-weight: 700; color: ${BRAND_BLUE}; }
  .page-number { font-size: 11px; color: ${MUTED}; }
  .page-body { flex: 1; }
  .hero { display: flex; align-items: center; gap: 16px; margin-bottom: 24px; }
  .logo { height: 48px; }
  .hero-name { font-size: 22px; font-weight: 700; }
  .muted { color: ${MUTED}; }
  .small { font-size: 11px; }
  .stat-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; margin: 12px 0; }
  .stat { background: ${CARD_BG}; border: 1px solid ${LINE}; border-radius: 8px; padding: 10px 12px; }
  .stat-label { font-size: 10px; text-transform: uppercase; letter-spacing: 0.04em; color: ${MUTED}; margin-bottom: 4px; }
  .stat-value { font-size: 16px; font-weight: 700; }
  .callout { border-radius: 8px; padding: 12px 14px; margin: 12px 0; font-size: 13px; }
  .callout-good { background: #ecfaf2; border: 1px solid ${BRAND_GREEN}; }
  .callout-warn { background: #fdf6e8; border: 1px solid ${BRAND_AMBER}; }
  .callout-info { background: #eaf2fc; border: 1px solid ${BRAND_BLUE}; }
  .callout-title { font-weight: 700; margin-bottom: 4px; }
  .callout ul { margin: 4px 0 0 18px; padding: 0; }
  .composition-chart { width: 100%; height: auto; margin: 12px 0; }
  .stat-grid-title { font-size: 13px; font-weight: 700; margin-top: 16px; color: ${BRAND_BLUE}; }
  .legend { font-size: 11px; color: ${MUTED}; margin-top: 4px; }
  .dot { display: inline-block; width: 9px; height: 9px; border-radius: 50%; margin: 0 4px 0 10px; vertical-align: middle; }
  .dot:first-child { margin-left: 0; }
  .table { width: 100%; border-collapse: collapse; font-size: 12px; margin: 12px 0; }
  .table th { text-align: left; font-size: 10px; text-transform: uppercase; color: ${MUTED}; border-bottom: 2px solid ${LINE}; padding: 6px 8px; }
  .table td { padding: 6px 8px; border-bottom: 1px solid ${LINE}; }
  .quality { font-size: 12px; color: ${MUTED}; background: ${CARD_BG}; border-radius: 8px; padding: 10px 12px; margin-top: 12px; }
  .quality ul { margin: 6px 0 0 18px; padding: 0; }
  .notes { font-size: 12px; margin-top: 16px; }
  .notes ul { margin: 6px 0 0 18px; padding: 0; }
</style>
</head>
<body>
  ${page(1, 'Resumo', page1Body)}
  ${page(2, 'Composição corporal', page2Body)}
  ${page(3, 'Medidas', page3Body)}
  ${page(4, 'Aderência', page4Body)}
  ${page(5, 'Próximo ciclo', page5Body + notesBlock)}
</body>
</html>`;
}
