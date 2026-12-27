import assert from 'node:assert/strict';
import { test } from 'node:test';
import sharp from 'sharp';
import { lireCoins, recadrer, type Point } from '../src/crop.ts';

const points = (...l: [number, number][]): Point[] => l.map(([x, y]) => ({ x, y }));
const FEUILLE = points([250, 200], [800, 150], [850, 800], [200, 850]);
/** Une feuille blanche de biais sur un fond bleu, avec une pastille de couleur près de chaque coin. */
const photo = (orientation?: number) => {
  const pastilles = [['#f00', 300, 245], ['#0f0', 755, 205], ['#ff0', 795, 755], ['#f0f', 260, 795]].map(([c, x, y]) => `<circle cx="${x}" cy="${Number(y) * 1.2}" r="26" fill="${c}"/>`).join('');
  const s = sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="1200"><rect width="1000" height="1200" fill="#1840a0"/><polygon fill="#fff" points="${FEUILLE.map((p) => `${p.x},${p.y * 1.2}`).join(' ')}"/>${pastilles}</svg>`));
  return orientation ? s.png().toBuffer().then((b) => sharp(b).rotate(-90).withMetadata({ orientation }).jpeg().toBuffer()) : s.jpeg().toBuffer();
};
const couleurs = async (b: Buffer) => {
  const { width, height } = await sharp(b).metadata();
  return Promise.all([[0.08, 0.07], [0.92, 0.07], [0.92, 0.93], [0.08, 0.93], [0.5, 0.5]].map(async ([x, y]) => (await sharp(await sharp(b).extract({ left: Math.round(x! * width) - 3, top: Math.round(y! * height) - 3, width: 6, height: 6 }).png().toBuffer()).stats()).channels.slice(0, 3).map((c) => (c.mean > 128 ? 1 : 0)).join('')));
};
const ATTENDU = ['100', '010', '110', '101', '111'];

test('la feuille est découpée et remise à plat, quel que soit l’ordre des coins', async () => {
  const p = await photo();
  for (const coins of [FEUILLE, [...FEUILLE].reverse(), [...FEUILLE.slice(2), ...FEUILLE.slice(0, 2)]]) {
    const r = await recadrer(p, coins);
    assert.ok(r);
    assert.deepEqual(await couleurs(r), ATTENDU);
  }
});

test('une photo couchée, à redresser selon l’EXIF, est recadrée pareil', async () => {
  const r = await recadrer(await photo(6), FEUILLE);
  assert.ok(r);
  assert.deepEqual(await couleurs(r), ATTENDU);
});

test('des coins peu crédibles laissent la photo telle quelle', async () => {
  for (const coins of [
    [], points([0, 0], [1, 1], [2, 2]), FEUILLE.map((p) => ({ x: p.x * 3, y: p.y * 3 })), // des pixels au lieu de 0 à 1000
    points([0, 0], [1000, 0], [1000, 1000], [0, 1000]), // la page remplit l'image
    points([400, 400], [500, 400], [500, 500], [400, 500]), // trop petit
    points([250, 200], [850, 800], [800, 150], [200, 850]), // croisés
    points([100, 100], [900, 100], [600, 900], [450, 900]), // un trapèze impossible
    points([500, 500], [500, 500], [500, 500], [500, 500]), points([NaN, 0], [900, 0], [900, 900], [0, 900]),
  ]) assert.equal(lireCoins(coins, 1000, 1200), null, JSON.stringify(coins));
  assert.equal(await recadrer(await photo(), []), null);
});
