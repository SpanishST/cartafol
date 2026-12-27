import path from 'node:path';
import { createRequire } from 'node:module';
import { createCanvas } from '@napi-rs/canvas';
import sharp from 'sharp';
import { msg } from './messages.ts';
import { ErreurTraduisible } from './shared/i18n.ts';

const COTE_MAX = 2000;
const PAGES_MAX = 300;
const pdfjs = path.dirname(createRequire(import.meta.url).resolve('pdfjs-dist/package.json'));
const ressource = (d: string) => path.join(pdfjs, d).replaceAll('\\', '/') + '/';

export class FormatRefuse extends ErreurTraduisible {}
export type Format = 'jpg' | 'png' | 'webp' | 'pdf';

/** Le format est lu dans le contenu, jamais dans le nom du fichier. */
export const reconnaitre = (b: Buffer): Format | null => {
  if (b.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return 'jpg';
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return 'webp';
  if (b.subarray(0, 1024).includes('%PDF-')) return 'pdf';
  return null;
};

const normaliser = (image: Buffer) =>
  sharp(image).rotate().resize({ width: COTE_MAX, height: COTE_MAX, fit: 'inside', withoutEnlargement: true }).flatten({ background: '#ffffff' }).jpeg({ quality: 85 }).toBuffer();

const pagesDuPdf = async (pdfBrut: Buffer): Promise<Buffer[]> => {
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const tache = getDocument({ data: new Uint8Array(pdfBrut), verbosity: 0, standardFontDataUrl: ressource('standard_fonts'), cMapUrl: ressource('cmaps'), cMapPacked: true, wasmUrl: ressource('wasm'), iccUrl: ressource('iccs') });
  try {
    const pdf = await tache.promise;
    if (pdf.numPages > PAGES_MAX) throw new FormatRefuse(msg('PDF de {n} pages, le maximum est {max}.', { n: pdf.numPages, max: PAGES_MAX }));
    const pages: Buffer[] = [];
    for (let n = 1; n <= pdf.numPages; n++) {
      const page = await pdf.getPage(n);
      const base = page.getViewport({ scale: 1 });
      const vue = page.getViewport({ scale: COTE_MAX / Math.max(base.width, base.height) });
      const toile = createCanvas(Math.ceil(vue.width), Math.ceil(vue.height));
      await page.render({ canvas: toile as unknown as HTMLCanvasElement, viewport: vue }).promise;
      pages.push(await normaliser(toile.toBuffer('image/png')));
      page.cleanup();
    }
    return pages;
  } catch (e) {
    if (e instanceof FormatRefuse) throw e;
    const nom = e instanceof Error ? e.name : '';
    throw new FormatRefuse(nom === 'PasswordException' ? msg('PDF protégé par un mot de passe.') : msg('PDF illisible.'));
  } finally { await tache.destroy(); }
};

/** Pages prêtes pour le modèle et l'affichage : redressées selon l'EXIF, réduites, en JPEG. */
export const preparer = async (fichier: Buffer): Promise<Buffer[]> => {
  const format = reconnaitre(fichier);
  if (!format) throw new FormatRefuse(msg('Format non pris en charge. Utilisez JPEG, PNG, WebP ou PDF.'));
  if (format === 'pdf') return pagesDuPdf(fichier);
  try { return [await normaliser(fichier)]; } catch { throw new FormatRefuse(msg('Image illisible.')); }
};
