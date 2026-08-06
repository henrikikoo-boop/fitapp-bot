import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { buildProgressReportPdf, type PdfReportData } from './pdf-report.js';

const baseData: PdfReportData = {
  studentName: 'Ana Souza',
  generatedAt: new Date('2026-08-06T12:00:00Z'),
  rangeLabel: 'últimos 30 dias',
  weightSeries: [
    { label: '01/08', weightKg: 72.4 },
    { label: '06/08', weightKg: 71.8 },
  ],
  bodyFatPct: 22.5,
  bodyFatSource: 'avaliação por foto',
  checkinStreak: 4,
  checkinCount: 21,
  adherenceRate: 78,
  measurements: [{ label: 'Cintura', value: '74 cm' }],
  notes: ['Reduziu o consumo de refrigerante.'],
};

describe('buildProgressReportPdf', () => {
  test('gera um PDF válido com cabeçalho, cross-reference e EOF', () => {
    const pdf = buildProgressReportPdf(baseData);

    const text = pdf.toString('latin1');
    assert.ok(pdf.length > 500, 'PDF não deve ser um stub vazio');
    assert.ok(text.startsWith('%PDF-1.4'), 'deve começar com a assinatura PDF');
    assert.ok(text.includes('xref'), 'deve conter cross-reference table');
    assert.ok(text.includes('startxref'), 'deve conter ponteiro xref');
    assert.ok(text.endsWith('%%EOF\n'), 'deve terminar com EOF');
  });

  test('inclui o conteúdo informado no stream', () => {
    const pdf = buildProgressReportPdf(baseData);
    const text = pdf.toString('latin1');

    assert.ok(text.includes('Cadia'), 'deve conter a marca');
    assert.ok(text.includes('Ana Souza'));
    assert.ok(text.includes('72.4 kg'));
    assert.ok(text.includes('21'));
  });

  test('converte acentos para WinAnsi sem quebrar a string PDF', () => {
    const data: PdfReportData = { ...baseData, notes: ['Aderência média de 78%.'] };
    let ok = false;
    assert.doesNotThrow(() => {
      const pdf = buildProgressReportPdf(data);
      ok = pdf.includes(Buffer.from('Ader', 'latin1'));
    });
    assert.ok(ok);
  });

  test('aceita aluno sem nome e sem gordura estimada', () => {
    const pdf = buildProgressReportPdf({
      ...baseData,
      studentName: null,
      bodyFatPct: null,
      bodyFatSource: null,
      adherenceRate: null,
    });
    assert.ok(pdf.toString('latin1').includes('Aluno'));
  });
});