import { CODES, LANGUAGES, type Language } from './shared/i18n.ts';
import { TEXTS } from './shared/texts.ts';
import { LOCALES } from './shared/translations.ts';

/** "npm run languages": where each language stands. "npm run languages -- es": what is missing, ready to paste into its file. */
const [requested] = process.argv.slice(2);
const missing = (l: Language) => (l === 'en' ? [] : TEXTS.filter((key) => !(key in LOCALES[l].texts)));
if (!requested) for (const l of CODES) console.log(`${l.padEnd(8)}${LANGUAGES[l].name.padEnd(20)}${TEXTS.length - missing(l).length}/${TEXTS.length}`);
else if (!CODES.includes(requested as Language)) { console.error(`Unknown language: ${requested}. Known: ${CODES.join(', ')}.`); process.exitCode = 1; }
else for (const key of missing(requested as Language)) console.log(`    ${JSON.stringify(key)}: '',`);
