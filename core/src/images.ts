import path from 'node:path';
import { createRequire } from 'node:module';
import { createCanvas } from '@napi-rs/canvas';
import sharp from 'sharp';
import { msg } from './messages.ts';
import { TranslatableError } from './shared/i18n.ts';

const MAX_SIDE = 2000;
const MAX_PAGES = 300;
const pdfjs = path.dirname(createRequire(import.meta.url).resolve('pdfjs-dist/package.json'));
const resource = (d: string) => path.join(pdfjs, d).replaceAll('\\', '/') + '/';

export class UnsupportedFormat extends TranslatableError {}
export type Format = 'jpg' | 'png' | 'webp' | 'pdf';

/** The format is read from the content, never from the file name. */
export const recognize = (b: Buffer): Format | null => {
  if (b.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return 'jpg';
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return 'webp';
  if (b.subarray(0, 1024).includes('%PDF-')) return 'pdf';
  return null;
};

const normalize = (image: Buffer) =>
  sharp(image).rotate().resize({ width: MAX_SIDE, height: MAX_SIDE, fit: 'inside', withoutEnlargement: true }).flatten({ background: '#ffffff' }).jpeg({ quality: 85 }).toBuffer();

const pdfPages = async (rawPdf: Buffer): Promise<Buffer[]> => {
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const task = getDocument({ data: new Uint8Array(rawPdf), verbosity: 0, standardFontDataUrl: resource('standard_fonts'), cMapUrl: resource('cmaps'), cMapPacked: true, wasmUrl: resource('wasm'), iccUrl: resource('iccs') });
  try {
    const pdf = await task.promise;
    if (pdf.numPages > MAX_PAGES) throw new UnsupportedFormat(msg('This PDF has {n} pages, the maximum is {max}.', { n: pdf.numPages, max: MAX_PAGES }));
    const pages: Buffer[] = [];
    for (let n = 1; n <= pdf.numPages; n++) {
      const page = await pdf.getPage(n);
      const base = page.getViewport({ scale: 1 });
      const view = page.getViewport({ scale: MAX_SIDE / Math.max(base.width, base.height) });
      const canvas = createCanvas(Math.ceil(view.width), Math.ceil(view.height));
      await page.render({ canvas: canvas as unknown as HTMLCanvasElement, viewport: view }).promise;
      pages.push(await normalize(canvas.toBuffer('image/png')));
      page.cleanup();
    }
    return pages;
  } catch (e) {
    if (e instanceof UnsupportedFormat) throw e;
    const name = e instanceof Error ? e.name : '';
    throw new UnsupportedFormat(name === 'PasswordException' ? msg('This PDF is protected by a password.') : msg('This PDF cannot be read.'));
  } finally { await task.destroy(); }
};

/** Pages ready for the model and for display: upright according to EXIF, reduced, as JPEG. */
export const prepare = async (file: Buffer): Promise<Buffer[]> => {
  const format = recognize(file);
  if (!format) throw new UnsupportedFormat(msg('Unsupported format. Use JPEG, PNG, WebP or PDF.'));
  if (format === 'pdf') return pdfPages(file);
  try { return [await normalize(file)]; } catch { throw new UnsupportedFormat(msg('This image cannot be read.')); }
};
