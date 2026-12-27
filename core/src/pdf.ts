import sharp from 'sharp';

/** Un PDF avec une image JPEG par page, sans recompression, à la largeur d'une feuille A4. */
export const pdfDepuisImages = async (images: Buffer[]): Promise<Buffer> => {
  const morceaux: Buffer[] = [], positions: number[] = [];
  let taille = 0;
  const ajouter = (x: string | Buffer) => { const m = typeof x === 'string' ? Buffer.from(x, 'latin1') : x; morceaux.push(m); taille += m.length; };
  const objet = (n: number, ...contenu: (string | Buffer)[]) => { positions[n] = taille; ajouter(`${n} 0 obj\n`); contenu.forEach(ajouter); ajouter('\nendobj\n'); };
  ajouter('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n');
  objet(1, '<</Type/Catalog/Pages 2 0 R>>');
  objet(2, `<</Type/Pages/Count ${images.length}/Kids[${images.map((_, i) => `${3 + i * 3} 0 R`).join(' ')}]>>`);
  for (const [i, image] of images.entries()) {
    const { width, height, channels } = await sharp(image).metadata();
    const n = 3 + i * 3, l = width > height ? 842 : 595, h = Math.round((l * height) / width);
    const dessin = `q ${l} 0 0 ${h} 0 0 cm /I Do Q`;
    objet(n, `<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${l} ${h}]/Resources<</XObject<</I ${n + 1} 0 R>>>>/Contents ${n + 2} 0 R>>`);
    objet(n + 1, `<</Type/XObject/Subtype/Image/Width ${width}/Height ${height}/BitsPerComponent 8/ColorSpace/${channels === 1 ? 'DeviceGray' : 'DeviceRGB'}/Filter/DCTDecode/Length ${image.length}>>stream\n`, image, '\nendstream');
    objet(n + 2, `<</Length ${dessin.length}>>stream\n${dessin}\nendstream`);
  }
  const debut = taille, total = positions.length;
  ajouter(`xref\n0 ${total}\n0000000000 65535 f \n${positions.slice(1).map((p) => `${String(p).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<</Size ${total}/Root 1 0 R>>\nstartxref\n${debut}\n%%EOF\n`);
  return Buffer.concat(morceaux);
};
