import puppeteer, { type Browser } from 'puppeteer';
import { logger } from './logger.js';

/**
 * Renderiza HTML para PDF via Chromium headless (Fase 7 do
 * cadia-execution-plan.md — relatório em HTML/CSS, não mais desenho manual
 * de PDF). Uma instância de navegador reaproveitada entre chamadas: abrir
 * Chromium por requisição seria caro demais para um relatório que qualquer
 * aluno pode pedir a qualquer momento.
 *
 * `--no-sandbox` é necessário porque o processo roda como root no container
 * de produção — é a configuração padrão para Puppeteer em Docker/CI, não
 * uma redução de segurança específica deste projeto (o conteúdo renderizado
 * é sempre gerado pelo próprio servidor, nunca HTML de terceiros).
 */
let browserPromise: Promise<Browser> | null = null;

async function getBrowser(): Promise<Browser> {
  if (!browserPromise) {
    browserPromise = puppeteer.launch({
      headless: true,
      args: ['--no-sandbox', '--disable-setuid-sandbox'],
      // Em produção (Alpine) aponta pro Chromium nativo do apk — o binário
      // que o puppeteer baixaria sozinho é glibc e não roda no musl do
      // Alpine. Sem a env var (dev local), cai no Chromium do próprio
      // puppeteer normalmente.
      executablePath: process.env.PUPPETEER_EXECUTABLE_PATH || undefined,
    }).catch((err) => {
      browserPromise = null; // permite tentar de novo na próxima chamada, em vez de travar para sempre
      throw err;
    });
  }
  return browserPromise;
}

export async function renderHtmlToPdf(html: string): Promise<Buffer> {
  if (process.env.DEBUG_DUMP_REPORT_HTML) {
    await import('node:fs').then((fs) => fs.writeFileSync('/tmp/last-report-debug.html', html));
  }
  const browser = await getBrowser();
  const page = await browser.newPage();
  try {
    // Conteúdo é 100% inline (logo já vem como data URI) — não há requisição
    // de rede para esperar, só o parse/layout do próprio documento.
    await page.setContent(html, { waitUntil: 'load' });
    const pdf = await page.pdf({ printBackground: true, preferCSSPageSize: true });
    return Buffer.from(pdf);
  } finally {
    await page.close();
  }
}

export async function closePdfRenderer(): Promise<void> {
  if (!browserPromise) return;
  try {
    const browser = await browserPromise;
    browserPromise = null;
    await browser.close();
  } catch (err) {
    logger.warn({ err }, 'falha ao encerrar o navegador de PDF');
  }
}
