import assert from 'node:assert/strict';
import { test } from 'node:test';
import sharp from 'sharp';
import { parseCorners, cropSheet, type Point } from '../src/crop.ts';

const points = (...l: [number, number][]): Point[] => l.map(([x, y]) => ({ x, y }));
const SHEET = points([250, 200], [800, 150], [850, 800], [200, 850]);
/** A white sheet at an angle on a blue background, with a coloured dot near each corner. */
const photo = (orientation?: number) => {
  const dots = [['#f00', 300, 245], ['#0f0', 755, 205], ['#ff0', 795, 755], ['#f0f', 260, 795]].map(([c, x, y]) => `<circle cx="${x}" cy="${Number(y) * 1.2}" r="26" fill="${c}"/>`).join('');
  const s = sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="1200"><rect width="1000" height="1200" fill="#1840a0"/><polygon fill="#fff" points="${SHEET.map((p) => `${p.x},${p.y * 1.2}`).join(' ')}"/>${dots}</svg>`));
  return orientation ? s.png().toBuffer().then((b) => sharp(b).rotate(-90).withMetadata({ orientation }).jpeg().toBuffer()) : s.jpeg().toBuffer();
};
const colors = async (b: Buffer) => {
  const { width, height } = await sharp(b).metadata();
  return Promise.all([[0.08, 0.07], [0.92, 0.07], [0.92, 0.93], [0.08, 0.93], [0.5, 0.5]].map(async ([x, y]) => (await sharp(await sharp(b).extract({ left: Math.round(x! * width) - 3, top: Math.round(y! * height) - 3, width: 6, height: 6 }).png().toBuffer()).stats()).channels.slice(0, 3).map((c) => (c.mean > 128 ? 1 : 0)).join('')));
};
const EXPECTED = ['100', '010', '110', '101', '111'];

test('the sheet is cut out and flattened, whatever the order of the corners', async () => {
  const p = await photo();
  for (const corners of [SHEET, [...SHEET].reverse(), [...SHEET.slice(2), ...SHEET.slice(0, 2)]]) {
    const r = await cropSheet(p, corners);
    assert.ok(r);
    assert.deepEqual(await colors(r), EXPECTED);
  }
});

test('a sideways photo, to be turned according to EXIF, is cropped the same way', async () => {
  const r = await cropSheet(await photo(6), SHEET);
  assert.ok(r);
  assert.deepEqual(await colors(r), EXPECTED);
});

test('unlikely corners leave the photo as it is', async () => {
  for (const corners of [
    [], points([0, 0], [1, 1], [2, 2]), SHEET.map((p) => ({ x: p.x * 3, y: p.y * 3 })), // pixels instead of 0 to 1000
    points([0, 0], [1000, 0], [1000, 1000], [0, 1000]), // the page fills the image
    points([400, 400], [500, 400], [500, 500], [400, 500]), // too small
    points([250, 200], [850, 800], [800, 150], [200, 850]), // crossed
    points([100, 100], [900, 100], [600, 900], [450, 900]), // an impossible trapezium
    points([500, 500], [500, 500], [500, 500], [500, 500]), points([NaN, 0], [900, 0], [900, 900], [0, 900]),
  ]) assert.equal(parseCorners(corners, 1000, 1200), null, JSON.stringify(corners));
  assert.equal(await cropSheet(await photo(), []), null);
});
