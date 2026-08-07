import { createCanvas } from '@napi-rs/canvas';
import { createRequire } from 'node:module';
import { dirname } from 'node:path';
// Build "legacy" é o exigido pelo pdfjs-dist para rodar em Node (sem DOM) —
// o build padrão avisa e degrada silenciosamente fora do navegador.
// eslint-disable-next-line import/extensions
import { getDocument, type PDFPageProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';

// Fontes padrão (Helvetica etc.) precisam do caminho físico do pacote —
// sem isso o pdf.js renderiza texto padrão em branco/errado silenciosamente.
const PDFJS_ROOT = dirname(createRequire(import.meta.url).resolve('pdfjs-dist/package.json'));
const STANDARD_FONT_DATA_URL = `file://${PDFJS_ROOT}/standard_fonts/`;

// Este projeto não inclui a lib "dom" (é um servidor Node): deriva o tipo do
// parâmetro de render diretamente do pdfjs-dist em vez de referenciar
// HTMLCanvasElement/CanvasRenderingContext2D, que não existem aqui.
type PdfRenderParams = Parameters<PDFPageProxy['render']>[0];

/**
 * Renderiza páginas de um PDF como PNG — usado na importação de estratégia
 * (cadia-refactor.md §6): o modelo de visão já configurado (GPT-5.6 Luna)
 * lê a mesma forma de imagem que já usa para foto de refeição, então PDF só
 * precisa virar imagem antes de entrar no caminho existente.
 *
 * A limpeza é `task.destroy()`, não `doc.destroy()` — o objeto resolvido por
 * `getDocument().promise` não tem esse método nesta versão do pdfjs-dist.
 */
export async function renderPdfPagesToPng(
  pdfBuffer: Buffer,
  opts: { maxPages?: number; scale?: number } = {},
): Promise<Buffer[]> {
  const maxPages = opts.maxPages ?? 6;
  const scale = opts.scale ?? 2;

  const task = getDocument({
    data: new Uint8Array(pdfBuffer),
    standardFontDataUrl: STANDARD_FONT_DATA_URL,
  });
  try {
    const doc = await task.promise;
    const pageCount = Math.min(doc.numPages, maxPages);
    const images: Buffer[] = [];
    for (let i = 1; i <= pageCount; i++) {
      const page: PDFPageProxy = await doc.getPage(i);
      const viewport = page.getViewport({ scale });
      const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
      const context = canvas.getContext('2d');
      // Os tipos de pdfjs-dist e @napi-rs/canvas descrevem canvas 2D de
      // formas incompatíveis mesmo sendo a integração oficial do pdfjs-dist
      // (é optionalDependency dele) — cast é o esperado aqui, não gambiarra.
      await page.render({ canvas, canvasContext: context, viewport } as unknown as PdfRenderParams).promise;
      images.push(canvas.toBuffer('image/png'));
      page.cleanup();
    }
    return images;
  } finally {
    await task.destroy();
  }
}

export interface PdfPageCount {
  pageCount: number;
  truncated: boolean;
}

export async function countPdfPages(pdfBuffer: Buffer, maxPages = 6): Promise<PdfPageCount> {
  const task = getDocument({
    data: new Uint8Array(pdfBuffer),
    standardFontDataUrl: STANDARD_FONT_DATA_URL,
  });
  try {
    const doc = await task.promise;
    return { pageCount: Math.min(doc.numPages, maxPages), truncated: doc.numPages > maxPages };
  } finally {
    await task.destroy();
  }
}
