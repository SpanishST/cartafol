import fs from 'node:fs';
import path from 'node:path';
import { config, ecrireJson, lireAttendus, lireRecherches, type Attendu, type Modele } from './config.ts';
import { empreinte, listerDocuments, preparerPages, type Entree } from './documents.ts';
import { VERSION } from '@cartafol/core/harness.ts';
import { BudgetAtteint, MoteurIndisponible, ReponseInvalide, RIEN } from '@cartafol/core/engine.ts';
import { decouper } from '@cartafol/core/search.ts';
import { depense, lire, moteurPour } from './reading.ts';
import { evaluer, type Resultat } from './search.ts';
import { bilan, comparerTelegram, enPourcent, type Essai } from './score.ts';

const PARALLELE = 4; // documents lus en même temps, par modèle
const dollars = (n: number) => `${n.toFixed(4).replace('.', ',')} $`;
const slug = (id: string) => id.replace(/[^\w.-]+/g, '_');
const fichierEssai = (m: Modele, e: Pick<Entree, 'id' | 'variante'>) => path.join(config.resultats, 'readings', slug(m.id), `${e.id}.${e.variante}.json`);

type Garde = Essai & { cle: string };
const cleDe = (m: Modele, e: Entree) => JSON.stringify([VERSION, m.raisonnement, config.domaines, empreinte(e)]);
const charger = (m: Modele, e: Entree): Garde | null => {
  const f = fichierEssai(m, e);
  if (!fs.existsSync(f)) return null;
  const g = JSON.parse(fs.readFileSync(f, 'utf8')) as Garde;
  return g.cle === cleDe(m, e) ? g : null;
};

const documentsOuErreur = () => {
  const d = listerDocuments();
  if (!d.length) throw new Error(`Aucun document dans ${path.join(config.donnees, 'documents')}.`);
  return d;
};

const commandeVerifier = async () => {
  const entrees = documentsOuErreur();
  let pages = 0;
  const soucis: string[] = [];
  for (const e of entrees) {
    try { pages += (await preparerPages(e)).length; } catch (err) { soucis.push(`${e.id} : ${err instanceof Error ? err.message : err}`); }
  }
  const ids = new Set(entrees.map((e) => e.id));
  const attendus = lireAttendus(), recherches = lireRecherches();
  for (const [id, a] of Object.entries(attendus)) {
    if (!ids.has(id)) soucis.push(`expected.json : aucun document « ${id} »`);
    if (!config.domaines.some((d) => d.nom === a.domaine)) soucis.push(`expected.json, ${id} : domaine inconnu « ${a.domaine} »`);
  }
  for (const r of recherches) if (!ids.has(r.document)) soucis.push(`searches.json : aucun document « ${r.document} »`);
  if (!config.cle) soucis.push('clé OpenRouter absente du fichier .env');
  console.log(`${ids.size} documents, dont ${entrees.filter((e) => e.variante === 'telegram').length} aussi reçus par Telegram, ${pages} pages au total.`);
  console.log(`${Object.values(attendus).filter((a) => a.verifie).length} documents avec valeurs vérifiées, ${recherches.length} recherches types.`);
  console.log(soucis.length ? `À corriger :\n- ${soucis.join('\n- ')}` : 'Tout est prêt.');
  if (soucis.length) process.exitCode = 1;
};

const commandeLire = async () => {
  const entrees = documentsOuErreur();
  let arret: MoteurIndisponible | null = null;
  await Promise.all(config.modeles.lecture.map(async (m) => {
    const file = entrees.filter((e) => { const g = charger(m, e); return !g || g.erreur; });
    if (file.length < entrees.length) console.log(`${m.id} : ${entrees.length - file.length} résultats déjà obtenus`);
    await Promise.all(Array.from({ length: PARALLELE }, async () => {
      for (let e = file.shift(); e && !arret; e = file.shift()) {
        const debut = performance.now();
        const garde: Garde = { cle: cleDe(m, e), modele: m.id, document: e.id, variante: e.variante, pages: 0, usage: RIEN, lecture: null, erreur: null };
        try {
          const images = await preparerPages(e);
          garde.pages = images.length;
          garde.lecture = await lire(m, images);
          garde.usage = garde.lecture.usage;
        } catch (err) {
          // Clé refusée ou plafond atteint : inutile d'essayer les autres documents.
          if (err instanceof BudgetAtteint || !config.cle) { arret = err as MoteurIndisponible; return; }
          garde.erreur = err instanceof Error ? err.message : String(err);
          if (err instanceof ReponseInvalide) garde.usage = err.usage;
        }
        ecrireJson(fichierEssai(m, e), garde);
        console.log(`${garde.erreur ? 'ÉCHEC' : 'lu   '} ${m.id} · ${e.id} (${e.variante}) · ${Math.round((performance.now() - debut) / 1000)} s · ${dollars(garde.usage.cout)}${garde.erreur ? ` · ${garde.erreur}` : ''}`);
      }
    }));
  }));
  console.log(`Dépense de ce lancement : ${dollars(depense.total)}`);
  if (arret) throw arret;
};

const premierModele = () => config.modeles.lecture[0]!;

const commandeAttendus = () => {
  const attendus: Record<string, Attendu> = lireAttendus();
  let ajoutes = 0;
  for (const e of documentsOuErreur()) {
    if (e.variante !== 'scan' || attendus[e.id]) continue;
    const l = charger(premierModele(), e)?.lecture;
    if (!l) continue;
    const valeurs = (n: 'date' | 'montant') => [...new Set(l.champs.filter((c) => c.nature === n && !c.probleme).map((c) => (n === 'montant' ? Number(c.valeur).toFixed(2) : c.valeur)))];
    attendus[e.id] = { verifie: false, domaine: l.domaine, emetteur: l.emetteur, dates: valeurs('date'), montants: valeurs('montant') };
    ajoutes++;
  }
  const f = path.join(config.donnees, 'expected.json');
  ecrireJson(f, attendus);
  console.log(`${ajoutes} documents ajoutés dans ${f}.\nComparez chacun avec le papier, corrigez, ajoutez ce qui manque, puis mettez "verifie": true.`);
};

const commandeRecherche = async () => {
  const recherches = lireRecherches();
  if (!recherches.length) throw new Error(`Aucune recherche dans ${path.join(config.donnees, 'searches.json')}.`);
  const passages = documentsOuErreur().filter((e) => e.variante === 'scan').flatMap((e) => { const l = charger(premierModele(), e)?.lecture; return l ? decouper(l.titre, l.description, l.pages.map((p) => p.contenu)).map((p) => ({ ...p, document: e.id })) : []; });
  if (!passages.length) throw new Error('Lancez d’abord « npm run bench -- lire ».');
  const { resultats, usage } = await evaluer(moteurPour(premierModele()), passages, recherches);
  ecrireJson(path.join(config.resultats, 'search.json'), resultats);
  for (const r of resultats) console.log(`${r.rang && r.rang <= 3 ? 'ok   ' : 'RATÉ '} « ${r.requete} » → ${r.document} : ${r.rang ? `rang ${r.rang}` : 'absent'}`);
  console.log(`${resultats.filter((r) => r.rang && r.rang <= 3).length} sur ${resultats.length} dans les 3 premiers, ${passages.length} passages, ${dollars(usage.cout)}`);
};

const commandeRapport = () => {
  const entrees = documentsOuErreur(), attendus = lireAttendus();
  const verifies = Object.values(attendus).filter((a) => a.verifie).length;
  const parModele = config.modeles.lecture.map((m) => ({ m, essais: entrees.flatMap((e) => charger(m, e) ?? []) })).filter((x) => x.essais.length);
  if (!parModele.length) throw new Error('Aucun résultat. Lancez d’abord « npm run bench -- lire ».');
  const bilans = parModele.map(({ m, essais }) => bilan(m.id, essais, attendus));
  const l: string[] = ['# Banc d’essai', '', `${new Set(entrees.map((e) => e.id)).size} documents, dont ${verifies} vérifiés à la main. Seuils : 95 % des dates et montants, bon document dans les 3 premiers pour 90 % des recherches.`, '',
    '| Modèle | Dates et montants | Domaine | Émetteur | Champs non prouvés | Mal séparés | Échecs | Coût pour 1 000 pages | Durée médiane |', '| --- | --- | --- | --- | --- | --- | --- | --- | --- |', ...bilans.map((b) => b.ligne), ''];
  for (const { m, essais } of parModele) if (essais.length < entrees.length) l.push(`**Incomplet :** ${m.id} a lu ${essais.length} entrées sur ${entrees.length}.`, '');
  if (!verifies) l.push('**Aucune valeur vérifiée :** les colonnes de justesse ne veulent encore rien dire. Lancez « npm run bench -- attendus ».', '');
  else {
    const ok = bilans.filter((b) => b.total && b.trouves / b.total >= 0.95).map((b) => b.modele);
    l.push(`**Lecture :** ${ok.length ? `seuil atteint par ${ok.join(', ')}` : 'aucun modèle n’atteint 95 %'}.`, '');
  }
  const tg = parModele.flatMap(({ m, essais }) => { const c = comparerTelegram(essais, attendus); return c ? [`| ${m.id} | ${enPourcent(c.scan.trouves, c.scan.total)} | ${enPourcent(c.telegram.trouves, c.telegram.total)} | ${c.documents} |`] : []; });
  if (tg.length) l.push('## Scan ou photo Telegram', '', '| Modèle | Scan | Telegram | Documents |', '| --- | --- | --- | --- |', ...tg, '');
  const fr = path.join(config.resultats, 'search.json');
  if (fs.existsSync(fr)) {
    const r = JSON.parse(fs.readFileSync(fr, 'utf8')) as Resultat[];
    const bons = r.filter((x) => x.rang && x.rang <= 3).length;
    l.push('## Recherche', '', `Bon document dans les 3 premiers : ${bons} sur ${r.length}, seuil ${bons / r.length >= 0.9 ? 'atteint' : 'non atteint'}.`, '', ...r.filter((x) => !x.rang || x.rang > 3).map((x) => `- « ${x.requete} » : attendu ${x.document}, reçu ${x.premiers.join(', ') || 'rien'}`), '');
  }
  if (bilans.some((b) => b.manques.length)) l.push('## Valeurs manquées', '', ...bilans.filter((b) => b.manques.length).flatMap((b) => [`### ${b.modele}`, '', ...b.manques.map((x) => `- ${x}`), '']));
  const f = path.join(config.resultats, 'report.md');
  fs.mkdirSync(config.resultats, { recursive: true });
  fs.writeFileSync(f, l.join('\n'));
  console.log(l.join('\n') + `\nRapport : ${f}`);
};

const commandes: Record<string, () => void | Promise<void>> = { verifier: commandeVerifier, lire: commandeLire, attendus: commandeAttendus, recherche: commandeRecherche, rapport: commandeRapport };
const commande = commandes[process.argv[2] ?? ''];
if (!commande) { console.error(`Usage : npm run bench -- <${Object.keys(commandes).join(' | ')}>`); process.exit(2); }
try { await commande(); } catch (e) { console.error(e instanceof Error ? e.message : e); process.exitCode = 1; }
