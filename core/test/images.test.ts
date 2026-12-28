import assert from 'node:assert/strict';
import { test } from 'node:test';
import sharp from 'sharp';
import { UnsupportedFormat, prepare, recognize } from '../src/images.ts';

// Standard font not embedded in the file, as in many invoices.
const pdf = (() => {
  const stream = 'BT /F1 40 Tf 20 150 Td (Total 84.20) Tj ET';
  const objects = ['<</Type/Catalog/Pages 2 0 R>>', '<</Type/Pages/Kids[3 0 R]/Count 1>>', '<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 300]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>', `<</Length ${stream.length}>>stream\n${stream}\nendstream`, '<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>'];
  let s = '%PDF-1.4\n'; const pos: number[] = [];
  objects.forEach((o, i) => { pos.push(s.length); s += `${i + 1} 0 obj${o}endobj\n`; });
  return Buffer.from(`${s}xref\n0 6\n0000000000 65535 f \n${pos.map((p) => `${String(p).padStart(10, '0')} 00000 n \n`).join('')}trailer<</Size 6/Root 1 0 R>>\nstartxref\n${s.length}\n%%EOF`, 'latin1');
})();

test('PDF: the text is drawn even if the font is not embedded', async () => {
  const [page] = await prepare(pdf);
  const { width, height } = await sharp(page).metadata();
  assert.deepEqual([width, height], [2000, 2000]);
  const { channels } = await sharp(page).extract({ left: 100, top: 700, width: 1700, height: 350 }).stats();
  assert.ok(channels[0]!.mean < 253 && channels[0]!.min < 50, `blank page? average ${channels[0]!.mean}`);
});
test('sideways photo: turned according to EXIF, then reduced', async () => {
  const image = await sharp({ create: { width: 3000, height: 1500, channels: 3, background: '#fff' } }).jpeg().withMetadata({ orientation: 6 }).toBuffer();
  const { width, height } = await sharp((await prepare(image))[0]).metadata();
  assert.deepEqual([width, height], [1000, 2000]);
});
test('format recognised from the content, clear refusal', async () => {
  assert.equal(recognize(pdf), 'pdf');
  await assert.rejects(prepare(Buffer.from('<svg/>')), UnsupportedFormat);
  await assert.rejects(prepare(Buffer.from([0xff, 0xd8, 0xff, 1, 2])), /This image cannot be read/);
});
