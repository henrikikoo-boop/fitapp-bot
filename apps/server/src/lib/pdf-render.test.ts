import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { countPdfPages, renderPdfPagesToPng } from './pdf-render.js';

// PDF mínimo válido, uma página com texto — só para exercitar o pipeline de
// leitura/renderização real (pdfjs-dist + @napi-rs/canvas), não a qualidade
// visual do resultado.
const MINIMAL_PDF = Buffer.from(
  `%PDF-1.4
1 0 obj
<< /Type /Catalog /Pages 2 0 R >>
endobj
2 0 obj
<< /Type /Pages /Kids [3 0 R] /Count 1 >>
endobj
3 0 obj
<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 100] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>
endobj
4 0 obj
<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>
endobj
5 0 obj
<< /Length 44 >>
stream
BT /F1 18 Tf 10 50 Td (Hello PDF) Tj ET
endstream
endobj
xref
0 6
0000000000 65535 f
trailer
<< /Size 6 /Root 1 0 R >>
startxref
0
%%EOF
`,
  'utf8',
);

describe('pdf-render (importação de estratégia, Fase 6)', () => {
  test('countPdfPages lê o número de páginas', async () => {
    const result = await countPdfPages(MINIMAL_PDF);
    assert.deepEqual(result, { pageCount: 1, truncated: false });
  });

  test('countPdfPages marca truncated quando o limite é menor que o total', async () => {
    const result = await countPdfPages(MINIMAL_PDF, 0);
    assert.equal(result.pageCount, 0);
    assert.equal(result.truncated, true);
  });

  test('renderPdfPagesToPng devolve um PNG válido por página', async () => {
    const images = await renderPdfPagesToPng(MINIMAL_PDF);
    assert.equal(images.length, 1);
    // Assinatura PNG: 89 50 4E 47 0D 0A 1A 0A.
    assert.deepEqual(images[0]!.subarray(0, 8), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    assert.ok(images[0]!.length > 100, 'PNG não pode ficar vazio/truncado');
  });

  test('renderPdfPagesToPng respeita maxPages', async () => {
    const images = await renderPdfPagesToPng(MINIMAL_PDF, { maxPages: 0 });
    assert.equal(images.length, 0);
  });
});
