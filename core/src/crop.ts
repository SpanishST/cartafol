import sharp from 'sharp';

/** Position in the image, from 0 to 1000 each way: that is what vision models know how to give. */
export type Point = { x: number; y: number };

const MAX_SIDE = 2000;
/** The sheet is cut slightly larger: corners given by a model are approximate, and a thin edge is better than a cut word. */
const MARGIN = 1.02;
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

/**
 * The corners in pixels, in the order top left, top right, bottom right, bottom left.
 * null if the sheet already fills the image or if the shape is not believable: the photo is then left as it is.
 */
export const parseCorners = (corners: Point[], width: number, height: number): Point[] | null => {
  if (corners.length !== 4 || corners.some(({ x, y }) => !(x >= -20 && x <= 1020 && y >= -20 && y <= 1020))) return null;
  let q = corners.map(({ x, y }) => ({ x: (Math.min(1000, Math.max(0, x)) / 1000) * width, y: (Math.min(1000, Math.max(0, y)) / 1000) * height }));
  const area = q.reduce((s, a, i) => { const b = q[(i + 1) % 4]!; return s + a.x * b.y - b.x * a.y; }, 0) / 2;
  if (area < 0) q.reverse();
  const share = Math.abs(area) / (width * height);
  if (share < 0.1 || share > 0.96) return null;
  const first = q.reduce((m, p, i) => (p.x + p.y < q[m]!.x + q[m]!.y ? i : m), 0);
  q = [...q.slice(first), ...q.slice(0, first)];
  // A sheet seen at an angle keeps corners close to 90° and opposite sides of similar length.
  for (let i = 0; i < 4; i++) {
    const a = q[(i + 3) % 4]!, s = q[i]!, c = q[(i + 1) % 4]!, sin = ((c.x - s.x) * (a.y - s.y) - (c.y - s.y) * (a.x - s.x)) / (distance(s, a) * distance(s, c));
    if (!(sin > 0.7)) return null;
  }
  const sides = q.map((p, i) => distance(p, q[(i + 1) % 4]!));
  return [0, 1].every((i) => Math.min(sides[i]!, sides[i + 2]!) / Math.max(sides[i]!, sides[i + 2]!) > 0.55) ? q : null;
};

/** Cuts the sheet out of the original photo and flattens it. null if there is nothing to crop. */
export const cropSheet = async (photo: Buffer, corners: Point[]): Promise<Buffer | null> => {
  const { autoOrient } = await sharp(photo).metadata();
  const seen = parseCorners(corners, autoOrient.width, autoOrient.height);
  if (!seen) return null;
  // Shrink the photo first: the sheet then has its final size, and the computation stays short and sharp.
  const side = (q: Point[], i: number, j: number) => Math.max(distance(q[i]!, q[i + 1]!), distance(q[j]!, q[(j + 1) % 4]!));
  const scale = Math.min(1, MAX_SIDE / Math.max(side(seen, 0, 2), side(seen, 1, 3)));
  const { data, info: { width: L, height: H } } = await sharp(photo).rotate().resize({ width: Math.round(autoOrient.width * scale) }).flatten({ background: '#ffffff' }).toColourspace('srgb').removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const cx = seen.reduce((s, p) => s + p.x, 0) / 4, cy = seen.reduce((s, p) => s + p.y, 0) / 4;
  const [p0, p1, p2, p3] = seen.map((p) => ({ x: (cx + (p.x - cx) * MARGIN) * scale, y: (cy + (p.y - cy) * MARGIN) * scale })) as [Point, Point, Point, Point];
  const l = Math.round(side([p0, p1, p2, p3], 0, 2)), h = Math.round(side([p0, p1, p2, p3], 1, 3));

  // Perspective: where each point of the flat page is in the photo.
  const dx1 = p1.x - p2.x, dx2 = p3.x - p2.x, dy1 = p1.y - p2.y, dy2 = p3.y - p2.y, sx = p0.x - p1.x + p2.x - p3.x, sy = p0.y - p1.y + p2.y - p3.y;
  const den = dx1 * dy2 - dx2 * dy1, g = (sx * dy2 - dx2 * sy) / den, k = (dx1 * sy - sx * dy1) / den;
  const a = p1.x - p0.x + g * p1.x, b = p3.x - p0.x + k * p3.x, d = p1.y - p0.y + g * p1.y, e = p3.y - p0.y + k * p3.y;
  const output = Buffer.allocUnsafe(l * h * 3);
  for (let j = 0, o = 0; j < h; j++) {
    const v = (j + 0.5) / h;
    for (let i = 0; i < l; i++) {
      const u = (i + 0.5) / l, w = g * u + k * v + 1;
      const x = Math.min(L - 1.001, Math.max(0, (a * u + b * v + p0.x) / w - 0.5)), y = Math.min(H - 1.001, Math.max(0, (d * u + e * v + p0.y) / w - 0.5));
      const x0 = x | 0, y0 = y | 0, fx = x - x0, fy = y - y0, n = (y0 * L + x0) * 3, s = n + L * 3;
      for (let c = 0; c < 3; c++) output[o++] = (data[n + c]! * (1 - fx) + data[n + 3 + c]! * fx) * (1 - fy) + (data[s + c]! * (1 - fx) + data[s + 3 + c]! * fx) * fy + 0.5;
    }
  }
  return sharp(output, { raw: { width: l, height: h, channels: 3 } }).jpeg({ quality: 85 }).toBuffer();
};
