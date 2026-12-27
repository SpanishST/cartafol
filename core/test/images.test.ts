import assert from 'node:assert/strict';
import { test } from 'node:test';
import sharp from 'sharp';
import { FormatRefuse, preparer, reconnaitre } from '../src/images.ts';

// Police standard non incluse dans le fichier, comme dans beaucoup de factures.
const pdf = (() => {
  const flux = 'BT /F1 40 Tf 20 150 Td (Total 84,20) Tj ET';
  const objets = ['<</Type/Catalog/Pages 2 0 R>>', '<</Type/Pages/Kids[3 0 R]/Count 1>>', '<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 300]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>', `<</Length ${flux.length}>>stream\n${flux}\nendstream`, '<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>'];
  let s = '%PDF-1.4\n'; const pos: number[] = [];
  objets.forEach((o, i) => { pos.push(s.length); s += `${i + 1} 0 obj${o}endobj\n`; });
  return Buffer.from(`${s}xref\n0 6\n0000000000 65535 f \n${pos.map((p) => `${String(p).padStart(10, '0')} 00000 n \n`).join('')}trailer<</Size 6/Root 1 0 R>>\nstartxref\n${s.length}\n%%EOF`, 'latin1');
})();

test('PDF : le texte est dessiné même si la police n’est pas incluse', async () => {
  const [page] = await preparer(pdf);
  const { width, height } = await sharp(page).metadata();
  assert.deepEqual([width, height], [2000, 2000]);
  const { channels } = await sharp(page).extract({ left: 100, top: 700, width: 1700, height: 350 }).stats();
  assert.ok(channels[0]!.mean < 253 && channels[0]!.min < 50, `page blanche ? moyenne ${channels[0]!.mean}`);
});
test('photo couchée : redressée selon l’EXIF, puis réduite', async () => {
  const image = await sharp({ create: { width: 3000, height: 1500, channels: 3, background: '#fff' } }).jpeg().withMetadata({ orientation: 6 }).toBuffer();
  const { width, height } = await sharp((await preparer(image))[0]).metadata();
  assert.deepEqual([width, height], [1000, 2000]);
});
test('format reconnu par le contenu, refus clair', async () => {
  assert.equal(reconnaitre(pdf), 'pdf');
  await assert.rejects(preparer(Buffer.from('<svg/>')), FormatRefuse);
  await assert.rejects(preparer(Buffer.from([0xff, 0xd8, 0xff, 1, 2])), /Image illisible/);
});
