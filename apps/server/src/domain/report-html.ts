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

/** Gráfico de linha simples em CSS puro (sem lib de gráficos): barras verticais na altura relativa ao peso. */
function weightChart(series: { label: string; weightKg: number }[]): string {
  if (series.length === 0) return '<p class="muted">Sem registros de peso suficientes para o gráfico.</p>';
  const values = series.map((p) => p.weightKg);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = Math.max(max - min, 0.5);
  const bars = series.map((point) => {
    const heightPct = 15 + ((point.weightKg - min) / span) * 75;
    return `<div class="bar-col"><div class="bar" style="height:${heightPct.toFixed(1)}%"></div><div class="bar-label">${esc(point.label)}</div></div>`;
  }).join('');
  return `<div class="chart">${bars}</div>`;
}

/** Barras empilhadas (massa magra + massa gorda) por ponto de avaliação. */
function bodyCompositionChart(points: ReportData['page3']['points']): string {
  if (points.length === 0) return '<p class="muted">Sem avaliações de composição corporal suficientes no período.</p>';
  const maxWeight = Math.max(...points.map((p) => p.weightKg));
  const bars = points.map((point) => {
    const totalPct = (point.weightKg / maxWeight) * 85;
    const fatShare = point.fatMassKg / point.weightKg;
    const fatPct = totalPct * fatShare;
    const leanPct = totalPct - fatPct;
    return `<div class="bar-col">
      <div class="stack" style="height:${totalPct.toFixed(1)}%">
        <div class="stack-fat" style="height:${((fatPct / totalPct) * 100).toFixed(1)}%"></div>
        <div class="stack-lean" style="height:${((leanPct / totalPct) * 100).toFixed(1)}%"></div>
      </div>
      <div class="bar-label">${esc(point.label)}</div>
    </div>`;
  }).join('');
  return `<div class="chart">${bars}</div><div class="legend"><span class="dot" style="background:${BRAND_AMBER}"></span> Massa gorda <span class="dot" style="background:${BRAND_RED}"></span> Massa magra</div>`;
}

function weeksTable(weeks: ReportData['page5']['weeks']): string {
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

function page(n: number, title: string, body: string): string {
  return `<section class="page">
    <header class="page-header"><span class="page-title">${esc(title)}</span><span class="page-number">Página ${n}/6</span></header>
    <div class="page-body">${body}</div>
  </section>`;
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
  `;

  const page2Body = `
    ${weightChart(data.page2.weightSeries)}
    <div class="stat-grid">
      ${statCard('Peso inicial', fmtKg(data.page2.summary.initialKg))}
      ${statCard('Peso atual', fmtKg(data.page2.summary.currentKg))}
      ${statCard('Mínima', fmtKg(data.page2.summary.minimumKg))}
      ${statCard('Máxima', fmtKg(data.page2.summary.maximumKg))}
      ${statCard('Média', fmtKg(data.page2.summary.averageKg))}
      ${statCard('Registros', String(data.page2.summary.recordCount))}
    </div>
    <div class="quality">
      <strong>Qualidade dos registros:</strong> confiança ${confidenceLabel(data.page2.dataQuality.confidence).toLowerCase()}
      ${data.page2.dataQuality.coveragePct !== null ? ` · cobertura de ${data.page2.dataQuality.coveragePct}% do período` : ''}
      ${data.page2.dataQuality.warnings.length ? `<ul>${data.page2.dataQuality.warnings.map((w) => `<li>${esc(w)}</li>`).join('')}</ul>` : ''}
    </div>
  `;

  const page3Body = data.page3.points.length
    ? `
    ${bodyCompositionChart(data.page3.points)}
    <div class="stat-grid">
      ${statCard('Percentual de gordura', fmtPct(data.page3.bodyFatPct))}
      ${statCard('Origem da estimativa', data.page3.bodyFatSource ?? '—')}
    </div>
    <p class="muted small">Estimativa por dobras cutâneas ou avaliação por foto — aproximação, não substitui exame clínico (bioimpedância, DEXA).</p>
  `
    : `<p class="muted">Sem dados suficientes para estimar composição corporal neste período. Registre uma avaliação por foto ou as 7 dobras de Pollock para habilitar esta página.</p>`;

  const page4Body = `
    <div class="stat-grid">
      ${data.page4.current.map((m) => statCard(m.label, m.value)).join('')}
    </div>
    ${data.page4.changes.length ? `<table class="table">
      <thead><tr><th>Medida</th><th>Inicial</th><th>Atual</th><th>Diferença</th></tr></thead>
      <tbody>${data.page4.changes.map((c) => `<tr>
        <td>${esc(c.label)}</td>
        <td>${c.initial ?? '—'} ${c.unit}</td>
        <td>${c.current ?? '—'} ${c.unit}</td>
        <td${c.change !== null && c.change < 0 ? ` style="color:${BRAND_GREEN}"` : ''}>${c.change === null ? '—' : `${c.change > 0 ? '+' : ''}${c.change} ${c.unit}`}</td>
      </tr>`).join('')}</tbody>
    </table>` : '<p class="muted">Sem histórico suficiente para comparar medidas ainda.</p>'}
  `;

  const page5Body = `
    ${weeksTable(data.page5.weeks)}
    <div class="stat-grid">
      ${statCard('Área mais consistente', data.page5.mostConsistentArea ?? '—')}
      ${statCard('Dia mais difícil', data.page5.hardestWeekday ?? '—')}
      ${statCard('Recuperações após falha', String(data.page5.recoveryCount))}
    </div>
    <div class="callout callout-warn">
      <div class="callout-title">Barreiras recorrentes</div>
      ${data.page5.recurringBarriers.length
        ? `<ul>${data.page5.recurringBarriers.map((b) => `<li>${esc(b.label)} — ${b.count}×</li>`).join('')}</ul>`
        : '<div>Nenhuma barreira recorrente identificada.</div>'}
    </div>
  `;

  const page6Body = `
    <div class="callout callout-good">
      <div class="callout-title">✅ O que funcionou</div>
      <div>${esc(data.page6.whatWorked ?? 'Ainda não há um padrão claro — siga registrando para identificarmos.')}</div>
    </div>
    <div class="callout callout-warn">
      <div class="callout-title">⚠️ O que dificultou</div>
      <div>${esc(data.page6.whatHindered ?? 'Nenhuma dificuldade recorrente identificada.')}</div>
    </div>
    <div class="callout callout-info">
      <div class="callout-title">🎯 Prioridade da próxima semana</div>
      <div>${esc(data.page6.nextPriority)}</div>
    </div>
    <div class="callout callout-info">
      <div class="callout-title">🤝 Compromisso escolhido</div>
      <div>${esc(data.page6.commitment)}</div>
    </div>
    <p class="muted">${data.page6.reviewDate ? `Próxima revisão: ${esc(data.page6.reviewDate)}` : ''}</p>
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
  .chart { display: flex; align-items: flex-end; gap: 8px; height: 180px; border-bottom: 1px solid ${LINE}; padding: 8px 4px 0; margin: 12px 0; }
  .bar-col { flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: flex-end; height: 100%; }
  .bar { width: 60%; background: ${BRAND_BLUE}; border-radius: 3px 3px 0 0; }
  .bar-label { font-size: 9px; color: ${MUTED}; margin-top: 6px; writing-mode: horizontal-tb; text-align: center; }
  .stack { width: 60%; display: flex; flex-direction: column-reverse; border-radius: 3px 3px 0 0; overflow: hidden; }
  .stack-fat { background: ${BRAND_AMBER}; width: 100%; }
  .stack-lean { background: ${BRAND_RED}; width: 100%; }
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
  ${page(2, 'Evolução de peso', page2Body)}
  ${page(3, 'Composição corporal', page3Body)}
  ${page(4, 'Medidas', page4Body)}
  ${page(5, 'Aderência', page5Body)}
  ${page(6, 'Próximo ciclo', page6Body + notesBlock)}
</body>
</html>`;
}
