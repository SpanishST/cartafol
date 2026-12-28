import assert from 'node:assert/strict';
import { test } from 'node:test';
import sharp from 'sharp';
import { prepare } from '../src/images.ts';
import { pdfFromImages } from '../src/pdf.ts';

test('generated PDF: readable, pages in order, colour and grey', async () => {
  const image = (width: number, height: number, background: string) => sharp({ create: { width, height, channels: 3, background } });
  const pages = await prepare(await pdfFromImages([await image(300, 400, '#f00').jpeg().toBuffer(), await image(400, 300, '#00f').jpeg().toBuffer(), await image(300, 400, '#888').grayscale().jpeg().toBuffer()]));
  const averages = await Promise.all(pages.map(async (p) => (await sharp(p).stats()).channels.map((c) => Math.round(c.mean / 51))));
  assert.deepEqual(averages, [[5, 0, 0], [0, 0, 5], [3, 3, 3]]);
  const { width, height } = await sharp(pages[1]).metadata();
  assert.ok(width! > height!, 'sideways page kept');
});
