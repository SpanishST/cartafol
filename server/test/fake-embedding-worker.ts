/** Stands in for the real model: checks the preparation of the text, and dies when a "crash" file is there. */
import fs from 'node:fs';
import path from 'node:path';

process.on('disconnect', () => process.exit());
process.on('message', ({ text }: { text: string }) => {
  if (fs.existsSync(path.join((JSON.parse(process.argv[2]!) as { dir: string }).dir, 'crash'))) process.exit(9);
  if (process.env.ORT_DISABLE_TELEMETRY !== '1') process.exit(8);
  process.send!(/^[QD]:/.test(text) ? { vector: Float32Array.from([1, text.length, 0]) } : { error: 'no prefix', loading: false });
});
process.send!({ ready: true });
