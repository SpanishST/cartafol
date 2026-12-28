/** Run by `npm version` at the root of the project: gives the app the same number, and Android the next version code. */
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const file = (name) => path.join(import.meta.dirname, name), read = (name) => readFileSync(file(name), 'utf8');
const { version } = JSON.parse(read('../package.json')), app = read('app.json'), before = JSON.parse(app).expo;
// Text replacements, so that the files keep their layout.
if (before.version !== version) writeFileSync(file('app.json'), app.replace(`"version": "${before.version}"`, `"version": "${version}"`).replace(/"versionCode": \d+/, `"versionCode": ${before.android.versionCode + 1}`));
const own = read('package.json');
writeFileSync(file('package.json'), own.replace(`"version": "${JSON.parse(own).version}"`, `"version": "${version}"`));
const lock = JSON.parse(read('package-lock.json'));
lock.version = lock.packages[''].version = version;
writeFileSync(file('package-lock.json'), `${JSON.stringify(lock, null, 2)}\n`);
