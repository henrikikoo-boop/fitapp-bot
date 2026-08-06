/**
 * Relatório de progresso em PDF (Sprint 5).
 *
 * Zero dependências: monta um PDF mínimo com as fontes base Helvetica e
 * desenha texto, linhas e tabelas via operadores de conteúdo. Fotos não são
 * embutidas (JPEG embutido exigiria DCT decoder); o relatório carrega resumo,
 * série de peso, medidas, % gordura, streaks e observações.
 */

export interface PdfReportData {
  studentName: string | null;
  generatedAt: Date;
  rangeLabel: string;
  weightSeries: { label: string; weightKg: number }[];
  bodyFatPct: number | null;
  bodyFatSource: string | null;
  checkinStreak: number;
  checkinCount: number;
  adherenceRate: number | null; // 0-100
  measurements: { label: string; value: string }[];
  notes: string[];
}

const PAGE_W = 595.28;
const PAGE_H = 842.04;
const MARGIN = 50;
const LINE_H = 15;

/** Converte texto para bytes WinAnsi/CP1252; caracteres fora viram '?'. */
function winAnsi(text: string): string {
  const map: Record<number, number> = {
    0x2013: 0x96, 0x2014: 0x97, 0x2018: 0x91, 0x2019: 0x92,
    0x201c: 0x93, 0x201d: 0x94, 0x2026: 0x85,
  };
  let out = '';
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 0;
    out += map[code] !== undefined ? String.fromCharCode(map[code]!)
      : code <= 0xff ? ch
      : '?';
  }
  return out;
}

function pdfString(text: string): string {
  return `(${winAnsi(text).replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)')})`;
}

class PdfWriter {
  private pageStreams: string[] = [];
  private activePage = -1;

  newPage(): void {
    this.pageStreams.push('');
    this.activePage = this.pageStreams.length - 1;
  }

  private get stream(): string {
    if (this.activePage < 0) throw new Error('página não iniciada');
    return this.pageStreams[this.activePage]!;
  }

  private set stream(value: string) {
    this.pageStreams[this.activePage] = value;
  }

  text(x: number, y: number, value: string, size: number, bold = false): void {
    this.stream += `BT /F${bold ? 2 : 1} ${size} Tf ${x.toFixed(2)} ${y.toFixed(2)} Td ${pdfString(value)} Tj ET\n`;
  }

  line(x1: number, y1: number, x2: number, y2: number, width = 1): void {
    this.stream += `${width} w\n${x1.toFixed(2)} ${y1.toFixed(2)} m ${x2.toFixed(2)} ${y2.toFixed(2)} l S\n`;
  }

  finish(): Buffer {
    const contentCount = this.pageStreams.length;
    const catalog = 1;
    const pages = 2;
    const fontH = 3;
    const fontB = 4;
    const streamStart = 5;
    const pageStart = streamStart + contentCount;

    const body: Record<number, string> = {};
    body[catalog] = `<< /Type /Catalog /Pages ${pages} 0 R >>`;
    body[pages] = `<< /Type /Pages /Kids [${Array.from({ length: contentCount }, (_, i) => `${pageStart + i} 0 R`).join(' ')}] /Count ${contentCount} >>`;
    body[fontH] = `<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>`;
    body[fontB] = `<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>`;
    for (let i = 0; i < contentCount; i++) {
      const content = this.pageStreams[i]!;
      body[streamStart + i] = `<< /Length ${Buffer.byteLength(content, 'binary')} >>\nstream\n${content}endstream`;
    }
    for (let i = 0; i < contentCount; i++) {
      body[pageStart + i] = `<< /Type /Page /Parent ${pages} 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] /Resources << /Font << /F1 ${fontH} 0 R /F2 ${fontB} 0 R >> >> /Contents ${streamStart + i} 0 R >>`;
    }
    const lastObject = pageStart + contentCount - 1;

    const chunks: Buffer[] = [Buffer.from('%PDF-1.4\n')];
    const offsets: number[] = [];
    let total = chunks[0]!.length;
    for (let n = 1; n <= lastObject; n++) {
      offsets[n] = total;
      const block = Buffer.from(`${n} 0 obj\n${body[n]}\nendobj\n`, 'binary');
      chunks.push(block);
      total += block.length;
    }

    const xrefLine = (n: number): string => (offsets[n] !== undefined ? `${String(offsets[n]).padStart(10, '0')} 00000 n ` : '0000000000 65535 f ');
    const xref = [
      'xref',
      `0 ${lastObject + 1}`,
      xrefLine(0),
      ...Array.from({ length: lastObject }, (_, i) => xrefLine(i + 1)),
      'trailer',
      `<< /Size ${lastObject + 1} /Root ${catalog} 0 R >>`,
      'startxref',
      String(total),
      '%%EOF',
      '',
    ];
    return Buffer.concat([...chunks, Buffer.from(xref.join('\n'), 'binary')]);
  }
}

export function buildProgressReportPdf(data: PdfReportData): Buffer {
  const pdf = new PdfWriter();
  pdf.newPage();

  const name = data.studentName?.trim() ? data.studentName.trim() : 'Aluno(a)';
  const left = MARGIN;
  let top = PAGE_H - MARGIN;

  // Cabeçalho
  pdf.text(left, top, 'Cadia — Relatório de Progresso', 18, true);
  top -= 22;
  pdf.text(left, top, `${name}  |  período: ${data.rangeLabel}  |  gerado em ${formatDate(data.generatedAt)}`, 10);
  pdf.line(left, top - 6, PAGE_W - MARGIN, top - 6, 2);
  top -= 24;

  // Resumo
  pdf.text(left, top, 'Resumo', 13, true);
  top -= LINE_H;
  const summary = [
    `Check-ins no período: ${data.checkinCount}`,
    `Série de check-in: ${data.checkinStreak} dia(s)`,
    data.adherenceRate !== null ? `Aderência média da dieta: ${data.adherenceRate}%` : 'Aderência média: —',
    data.bodyFatPct !== null ? `Gordura estimada: ${data.bodyFatPct}% (${data.bodyFatSource ?? 'estimativa'})` : 'Gordura estimada: —',
  ];
  for (const item of summary) {
    pdf.text(left + 4, top, `- ${item}`, 11);
    top -= LINE_H;
  }
  top -= 8;

  // Peso recente (duas colunas)
  const rows = data.weightSeries.slice(-28);
  if (rows.length > 0) {
    pdf.text(left, top, 'Peso (kg)', 13, true);
    top -= LINE_H;
    const half = Math.ceil(rows.length / 2);
    for (let i = 0; i < half; i++) {
      const row = rows[i]!;
      pdf.text(left, top, `${row.label}: ${row.weightKg.toFixed(1)} kg`, 11);
      const second = rows[i + half];
      if (second) pdf.text(left + 260, top, `${second.label}: ${second.weightKg.toFixed(1)} kg`, 11);
      top -= LINE_H;
    }
    top -= 8;
  }

  // Medidas
  const measures = data.measurements.slice(0, 16);
  if (measures.length > 0) {
    pdf.line(left, top, PAGE_W - MARGIN, top, 1);
    top -= LINE_H;
    pdf.text(left, top, 'Medidas', 13, true);
    top -= LINE_H;
    for (let i = 0; i < measures.length; i += 2) {
      const a = measures[i]!;
      pdf.text(left, top, `${a.label}: ${a.value}`, 11);
      const b = measures[i + 1];
      if (b) pdf.text(left + 260, top, `${b.label}: ${b.value}`, 11);
      top -= LINE_H;
    }
    top -= 8;
  }

  // Observações
  if (data.notes.length > 0) {
    pdf.text(left, top, 'Observações', 13, true);
    top -= LINE_H;
    for (const note of data.notes.slice(0, 8)) {
      pdf.text(left + 4, top, `- ${note}`, 11);
      top -= LINE_H;
    }
  }

  // Rodapé
  pdf.line(left, 70, PAGE_W - MARGIN, 70, 1);
  pdf.text(left, 58, 'Relatório gerado pelo assistente da Cadia. Estimativas são dados de apoio e não substituem a avaliação de um profissional.', 9);

  return pdf.finish();
}

function formatDate(date: Date): string {
  return date.toLocaleDateString('pt-BR');
}