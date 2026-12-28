import sharp from 'sharp';

/** A PDF with one JPEG image per page, without recompression, at the width of an A4 sheet. */
export const pdfFromImages = async (images: Buffer[]): Promise<Buffer> => {
  const pieces: Buffer[] = [], positions: number[] = [];
  let size = 0;
  const add = (x: string | Buffer) => { const m = typeof x === 'string' ? Buffer.from(x, 'latin1') : x; pieces.push(m); size += m.length; };
  const object = (n: number, ...content: (string | Buffer)[]) => { positions[n] = size; add(`${n} 0 obj\n`); content.forEach(add); add('\nendobj\n'); };
  add('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n');
  object(1, '<</Type/Catalog/Pages 2 0 R>>');
  object(2, `<</Type/Pages/Count ${images.length}/Kids[${images.map((_, i) => `${3 + i * 3} 0 R`).join(' ')}]>>`);
  for (const [i, image] of images.entries()) {
    const { width, height, channels } = await sharp(image).metadata();
    const n = 3 + i * 3, l = width > height ? 842 : 595, h = Math.round((l * height) / width);
    const drawing = `q ${l} 0 0 ${h} 0 0 cm /I Do Q`;
    object(n, `<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${l} ${h}]/Resources<</XObject<</I ${n + 1} 0 R>>>>/Contents ${n + 2} 0 R>>`);
    object(n + 1, `<</Type/XObject/Subtype/Image/Width ${width}/Height ${height}/BitsPerComponent 8/ColorSpace/${channels === 1 ? 'DeviceGray' : 'DeviceRGB'}/Filter/DCTDecode/Length ${image.length}>>stream\n`, image, '\nendstream');
    object(n + 2, `<</Length ${drawing.length}>>stream\n${drawing}\nendstream`);
  }
  const start = size, total = positions.length;
  add(`xref\n0 ${total}\n0000000000 65535 f \n${positions.slice(1).map((p) => `${String(p).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<</Size ${total}/Root 1 0 R>>\nstartxref\n${start}\n%%EOF\n`);
  return Buffer.concat(pieces);
};
