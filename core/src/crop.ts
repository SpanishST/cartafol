import sharp from 'sharp';

/** Position dans l'image, de 0 à 1000 dans chaque sens : c'est ce que les modèles de vision savent donner. */
export type Point = { x: number; y: number };

const COTE_MAX = 2000;
/** La feuille est prise un peu plus large : les coins donnés par un modèle sont approximatifs, mieux vaut un liseré qu'un mot coupé. */
const MARGE = 1.02;
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

/**
 * Les coins en pixels, dans l'ordre haut gauche, haut droite, bas droite, bas gauche.
 * null si la feuille remplit déjà l'image ou si la forme n'est pas crédible : la photo reste alors telle quelle.
 */
export const lireCoins = (coins: Point[], largeur: number, hauteur: number): Point[] | null => {
  if (coins.length !== 4 || coins.some(({ x, y }) => !(x >= -20 && x <= 1020 && y >= -20 && y <= 1020))) return null;
  let q = coins.map(({ x, y }) => ({ x: (Math.min(1000, Math.max(0, x)) / 1000) * largeur, y: (Math.min(1000, Math.max(0, y)) / 1000) * hauteur }));
  const aire = q.reduce((s, a, i) => { const b = q[(i + 1) % 4]!; return s + a.x * b.y - b.x * a.y; }, 0) / 2;
  if (aire < 0) q.reverse();
  const part = Math.abs(aire) / (largeur * hauteur);
  if (part < 0.1 || part > 0.96) return null;
  const premier = q.reduce((m, p, i) => (p.x + p.y < q[m]!.x + q[m]!.y ? i : m), 0);
  q = [...q.slice(premier), ...q.slice(0, premier)];
  // Une feuille vue de biais garde des angles proches de 90° et des côtés opposés comparables.
  for (let i = 0; i < 4; i++) {
    const a = q[(i + 3) % 4]!, s = q[i]!, c = q[(i + 1) % 4]!, sinus = ((c.x - s.x) * (a.y - s.y) - (c.y - s.y) * (a.x - s.x)) / (distance(s, a) * distance(s, c));
    if (!(sinus > 0.7)) return null;
  }
  const cotes = q.map((p, i) => distance(p, q[(i + 1) % 4]!));
  return [0, 1].every((i) => Math.min(cotes[i]!, cotes[i + 2]!) / Math.max(cotes[i]!, cotes[i + 2]!) > 0.55) ? q : null;
};

/** Découpe la feuille dans la photo d'origine et la remet à plat. null s'il n'y a rien à recadrer. */
export const recadrer = async (photo: Buffer, coins: Point[]): Promise<Buffer | null> => {
  const { autoOrient } = await sharp(photo).metadata();
  const vus = lireCoins(coins, autoOrient.width, autoOrient.height);
  if (!vus) return null;
  // Réduire d'abord la photo : la feuille y a alors sa taille finale, et le calcul reste court et net.
  const cote = (q: Point[], i: number, j: number) => Math.max(distance(q[i]!, q[i + 1]!), distance(q[j]!, q[(j + 1) % 4]!));
  const echelle = Math.min(1, COTE_MAX / Math.max(cote(vus, 0, 2), cote(vus, 1, 3)));
  const { data, info: { width: L, height: H } } = await sharp(photo).rotate().resize({ width: Math.round(autoOrient.width * echelle) }).flatten({ background: '#ffffff' }).toColourspace('srgb').removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const cx = vus.reduce((s, p) => s + p.x, 0) / 4, cy = vus.reduce((s, p) => s + p.y, 0) / 4;
  const [p0, p1, p2, p3] = vus.map((p) => ({ x: (cx + (p.x - cx) * MARGE) * echelle, y: (cy + (p.y - cy) * MARGE) * echelle })) as [Point, Point, Point, Point];
  const l = Math.round(cote([p0, p1, p2, p3], 0, 2)), h = Math.round(cote([p0, p1, p2, p3], 1, 3));

  // Perspective : où se trouve, dans la photo, chaque point de la page à plat.
  const dx1 = p1.x - p2.x, dx2 = p3.x - p2.x, dy1 = p1.y - p2.y, dy2 = p3.y - p2.y, sx = p0.x - p1.x + p2.x - p3.x, sy = p0.y - p1.y + p2.y - p3.y;
  const den = dx1 * dy2 - dx2 * dy1, g = (sx * dy2 - dx2 * sy) / den, k = (dx1 * sy - sx * dy1) / den;
  const a = p1.x - p0.x + g * p1.x, b = p3.x - p0.x + k * p3.x, d = p1.y - p0.y + g * p1.y, e = p3.y - p0.y + k * p3.y;
  const sortie = Buffer.allocUnsafe(l * h * 3);
  for (let j = 0, o = 0; j < h; j++) {
    const v = (j + 0.5) / h;
    for (let i = 0; i < l; i++) {
      const u = (i + 0.5) / l, w = g * u + k * v + 1;
      const x = Math.min(L - 1.001, Math.max(0, (a * u + b * v + p0.x) / w - 0.5)), y = Math.min(H - 1.001, Math.max(0, (d * u + e * v + p0.y) / w - 0.5));
      const x0 = x | 0, y0 = y | 0, fx = x - x0, fy = y - y0, n = (y0 * L + x0) * 3, s = n + L * 3;
      for (let c = 0; c < 3; c++) sortie[o++] = (data[n + c]! * (1 - fx) + data[n + 3 + c]! * fx) * (1 - fy) + (data[s + c]! * (1 - fx) + data[s + 3 + c]! * fx) * fy + 0.5;
    }
  }
  return sharp(sortie, { raw: { width: l, height: h, channels: 3 } }).jpeg({ quality: 85 }).toBuffer();
};
