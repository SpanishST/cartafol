import { CODES, LANGUES, type Langue } from './shared/i18n.ts';
import en from './shared/locales/en.ts';
import { FICHIERS } from './shared/translations.ts';

/** « npm run languages » : où en est chaque langue. « npm run languages -- es » : ce qui manque, prêt à coller dans son fichier. */
const cles = Object.entries(en.textes), [demandee] = process.argv.slice(2);
const manque = (l: Langue) => (l === 'fr' ? [] : cles.filter(([c]) => !(c in FICHIERS[l].textes)));
if (!demandee) for (const l of CODES) console.log(`${l.padEnd(8)}${LANGUES[l].nom.padEnd(20)}${cles.length - manque(l).length}/${cles.length}`);
else if (!CODES.includes(demandee as Langue)) { console.error(`Langue inconnue : ${demandee}. Connues : ${CODES.join(', ')}.`); process.exitCode = 1; }
else for (const [c, texte] of manque(demandee as Langue)) console.log(`    // ${JSON.stringify(texte)}\n    ${JSON.stringify(c)}: '',`);
