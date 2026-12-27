/**
 * Parcours de l'app installée dans un émulateur Android, contre le vrai serveur et un faux modèle.
 * node mobile/test/emulator.ts <apk> : l'émulateur doit être démarré ; SCREENSHOTS=dossier garde une image de chaque écran.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as attendre } from 'node:timers/promises';
import { chromium } from 'playwright-core';
import { pdfDepuisImages } from '../../core/src/pdf.ts';
import en from '../../core/src/shared/locales/en.ts';
import { demarrer, dossierTemporaire, jusqua } from '../../server/test/helpers.ts';
import { dessiner, fauxModele } from '../../web/test/papers.ts';

const APP = 'fr.cartafol.app', captures = process.env.SCREENSHOTS, apk = process.argv[2], serie = process.env.TEST_DEVICE ?? 'emulator-5554';
if (captures) fs.mkdirSync(captures, { recursive: true });
const adb = (...a: string[]) => execFileSync('adb', ['-s', serie, ...a], { maxBuffer: 50e6 });
const sh = (c: string) => adb('shell', c).toString();
type Noeud = { texte: string; label: string; classe: string; x: number; y: number; haut: number; bas: number; actif: boolean };
const decoder = (t: string) => t.replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/[\u00a0\u202f]/g, ' ');
const ecran = (): Noeud[] => {
  let xml = '';
  try { sh('uiautomator dump /sdcard/ui.xml'); xml = sh('cat /sdcard/ui.xml'); } catch { return []; }
  return [...xml.matchAll(/<node ([^>]*)>/g)].map(([, a]) => {
    const v = (k: string) => decoder(new RegExp(`(?:^| )${k}="([^"]*)"`).exec(a!)?.[1] ?? ''), b = v('bounds').match(/\d+/g)!.map(Number) as [number, number, number, number];
    return { texte: v('text'), label: v('content-desc'), classe: v('class'), x: (b[0] + b[2]) / 2, y: (b[1] + b[3]) / 2, haut: b[1], bas: b[3], actif: v('enabled') === 'true' };
  });
};
const colle = (n: Noeud, q: string | RegExp) => [n.texte, n.label].some((t) => t && (typeof q === 'string' ? t === q : q.test(t)));
const voir = async (q: string | RegExp, ms = 15_000): Promise<Noeud> => {
  let l: Noeud[] = [];
  for (const fin = Date.now() + ms; Date.now() < fin; await attendre(150)) { l = ecran(); const n = l.find((x) => colle(x, q) && x.bas > x.haut); if (n) return n; }
  throw new Error(`Introuvable : ${q}\nÀ l'écran : ${l.map((n) => n.texte || n.label).filter(Boolean).join(' | ')}`);
};
const absent = async (q: string | RegExp) => { await jusqua(() => { const l = ecran(); return l.length > 0 && !l.some((n) => colle(n, q)); }); };
const toucher = async (q: string | RegExp, ms?: number) => { const n = await voir(q, ms); sh(`input tap ${n.x} ${n.y}`); await attendre(400); };
const basculer = async (label: string) => { let n: Noeud | undefined; await jusqua(() => (n = ecran().find((x) => /Switch/.test(x.classe) && colle(x, label))), 15_000); sh(`input tap ${n!.x} ${n!.y}`); await attendre(400); };
const descendre = async (q: string | RegExp, tours = 6) => { for (let i = 0; i < tours; i++) { const n = ecran().find((x) => colle(x, q)); if (n && n.y < 2000) return n; sh('input swipe 540 1500 540 800 300'); await attendre(500); } return voir(q, 1000); };
const ecrire = async (label: string, t: string) => { let n: Noeud | undefined; await jusqua(() => { n = ecran().find((x) => /EditText/.test(x.classe) && colle(x, label)); return n; }, 15_000); sh(`input tap ${n!.x} ${n!.y}`); await attendre(400); sh('input keyevent KEYCODE_MOVE_END'); sh(`input keyevent ${Array(40).fill('67').join(' ')}`); sh(`input text '${t.replace(/ /g, '%s')}'`); await attendre(300); };
const retour = async () => { sh('input keyevent 4'); await attendre(600); };
const clavierFerme = async () => { if (/mInputShown=true/.test(sh('dumpsys input_method'))) await retour(); };
const photo = async (nom: string) => { if (!captures) return; await attendre(500); fs.writeFileSync(path.join(captures, `${nom}.png`), adb('exec-out', 'screencap', '-p')); };
const reseau = (oui: boolean) => { sh(`cmd connectivity airplane-mode ${oui ? 'disable' : 'enable'}`); };
const ouvrirLien = (l: string) => sh(`am start -W -a android.intent.action.VIEW -d '${l}' ${APP}`);
/** Aucun texte de l'app en français. Les documents d'exemple le sont, leurs mots sont donc écartés. */
const sansFrancais = async (nom: string) => {
  const propres = (await s.api('GET', '/api/documents?limite=50')).corps.documents.flatMap((d: any) => [d.titre, d.emetteur, d.domaine]).filter(Boolean) as string[];
  const cles = new Set(Object.entries(en.textes).filter(([fr, en]) => fr !== en).map(([fr]) => fr.split('##')[0]!));
  assert.deepEqual(ecran().flatMap((n) => [n.texte, n.label]).filter((x) => cles.has(x) && !propres.includes(x)), [], nom);
};
const etape = async (nom: string, f: () => Promise<unknown>) => { const t = Date.now(); try { await f(); console.log(`✔ ${nom} (${((Date.now() - t) / 1000).toFixed(1)} s)`); } catch (e) { console.log(`✖ ${nom}`); await photo('echec'); throw e; } };

const dossier = dossierTemporaire(), modele = fauxModele(), s = await demarrer(dossier, modele, 8, { OPENROUTER_URL: 'http://127.0.0.1:1/v1' });
const port = Number(new URL(await s.app.listen({ host: '127.0.0.1', port: 0 })).port), serveur = `http://10.0.2.2:${port}`;
const code = async () => { const { corps } = await s.api('POST', '/api/appareils/lien', { adresse: serveur }); return corps.lien as string; };
const documents = async () => (await s.api('GET', '/api/documents?limite=50')).corps as { total: number; documents: any[] };

try {
  const nav = await chromium.launch({ channel: process.env.TEST_BROWSER ?? 'msedge' }), papiers = await dessiner(nav), tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'papiers-'));
  await nav.close();
  sh('rm -rf /sdcard/Pictures/cartafol; mkdir -p /sdcard/Pictures/cartafol');
  for (const n of [1, 2, 3, 4, 5, 6]) { const f = path.join(tmp, `papier-${n}.jpg`); fs.writeFileSync(f, papiers[n]!); adb('push', f, '/sdcard/Pictures/cartafol/'); sh(`am broadcast -a android.intent.action.MEDIA_SCANNER_SCAN_FILE -d file:///sdcard/Pictures/cartafol/papier-${n}.jpg`); await attendre(1100); }
  const pdf = path.join(tmp, 'garantie.pdf'); fs.writeFileSync(pdf, await pdfDepuisImages([papiers[6]!])); adb('push', pdf, '/sdcard/Download/garantie.pdf');
  const contrat = path.join(tmp, 'contrat.pdf'); fs.writeFileSync(contrat, await pdfDepuisImages([papiers[7]!])); adb('push', contrat, '/sdcard/Download/contrat.pdf');
  if (apk) adb('install', '-r', apk);
  sh(`pm clear ${APP}`); sh(`cmd locale set-app-locales ${APP} --user 0 --locales fr-FR`); sh(`pm grant ${APP} android.permission.CAMERA`); reseau(true); adb('logcat', '-c');
  await s.api('POST', '/api/compte', { motdepasse: 'tiroir a papiers' });

  await etape('relier par adresse et mot de passe', async () => {
    sh(`am start -W -n ${APP}/.MainActivity`);
    await voir('Reliez ce téléphone à votre serveur', 40_000);
    await photo('relier');
    await descendre('Relier');
    await ecrire('Adresse du serveur', `10.0.2.2:${port}`); await clavierFerme();
    await descendre('Relier'); await ecrire('Mot de passe de Cartafol', 'mauvais'); await clavierFerme();
    await toucher('Relier'); await voir(/incorrect|faux|n’est pas le bon/i);
    await photo('relier-erreur');
  });
  await etape('relier par le code', async () => {
    sh(`am force-stop ${APP}`); ouvrirLien(await code());
    await voir(/Relier à ce serveur/); await photo('relier-lien');
    await toucher('Relier ce téléphone');
    await voir(/Aucun document pour l’instant/); await photo('accueil-vide');
    assert.equal((await s.api('GET', '/api/appareils')).corps.appareils.length, 1);
  });
  /** Les `n` plus anciennes photos, ou la plus récente. */
  const choisirPhotos = async (n: number | 'recente') => {
    await toucher('Photos');
    const l = await (async () => { for (let i = 0; i < 40; i++) { const v = ecran().filter((x) => /^(Photo taken|Photo prise)/.test(x.label)); if (v.length >= 6) return v; await attendre(300); } throw new Error('galerie introuvable'); })();
    // La plus récente d'abord dans la galerie : on touche dans l'ordre des pages.
    for (const x of (n === 'recente' ? l.slice(0, 1) : l.slice(-n).reverse())) { sh(`input tap ${x.x} ${x.y}`); await attendre(300); }
    await toucher(/^(Add|Ajouter|Done|OK)/);
  };
  await etape('hors ligne : préparer et envoyer', async () => {
    await choisirPhotos(5);
    await voir('5 pages prêtes'); await photo('lot-auto');
    reseau(false);
    sh(`am force-stop ${APP}`); sh(`am start -W -n ${APP}/.MainActivity`);
    await toucher(/à envoyer/, 30_000); await voir('5 pages prêtes');
    await basculer('Séparer automatiquement'); await voir('Couper ici'); await photo('lot-coupes');
    await basculer('Séparer automatiquement'); await toucher(/^Envoyer les/);
    await voir(/injoignable/); await photo('envoi-hors-ligne');
    assert.equal((await documents()).total, 0);
    sh(`am force-stop ${APP}`);
  });
  await etape('le réseau revient : les pages arrivent seules', async () => {
    sh(`am start -W -n ${APP}/.MainActivity`); await voir(/en (cours|attente) d’envoi/, 30_000); await photo('accueil-attente');
    reseau(true);
    await jusqua(async () => (await documents()).total >= 2, 60_000);
    await s.repos();
    assert.deepEqual((await documents()).documents.map((d) => d.titre).sort().length, (await documents()).total);
    sh('input swipe 540 900 540 1500 200');
    await absent(/en (cours|attente) d’envoi/); await photo('accueil');
  });
  const { documents: ds } = await documents();
  console.log(ds.map((d) => `  ${d.titre} — ${d.domaine}, ${d.etat}`).join('\n'));
  await etape('envoyer un PDF', async () => {
    const avant = (await documents()).total;
    sh('input swipe 540 900 540 1600 200'); await toucher('PDF');
    // Le volet du sélecteur d'Android s'ouvre plus ou moins vite : recommencer si le toucher est tombé à côté.
    for (let i = 0; ; i++) {
      await toucher(/^(Show roots|Afficher les racines)/, 20_000); await attendre(1200); await toucher(/^(Downloads|Téléchargements)$/);
      try { await toucher('garantie.pdf', 6000); break; } catch (e) { if (i === 2) throw e; }
    }
    await voir(/trouvé dans/, 30_000); await photo('envoi-termine');
    assert.equal((await documents()).total, avant + 1);
    await toucher('Voir mes documents');
  });
  await etape('rechercher', async () => {
    await toucher('Que cherchez-vous ?'); await ecrire('Rechercher', 'electricite'); sh('input keyevent 66');
    await voir(/^\d+ documents?$/); await clavierFerme(); await photo('recherche');
  });
  const elec = ds.find((d) => /lectricit/i.test(d.titre))!;
  await etape('ouvrir, voir le passage, zoomer', async () => {
    await toucher(elec.titre); await voir('Lire'); await photo('document');
    await toucher('Lire'); await voir('Contenu'); await attendre(1200); await photo('lecture');
    sh('input tap 540 1000; input tap 540 1000'); await attendre(900); await photo('lecture-zoom');
    await toucher('Contenu'); await attendre(500); await photo('contenu'); await retour();
    const c = (await s.api('GET', `/api/documents/${elec.id}`)).corps.champs[0];
    const cle = c.cle[0].toUpperCase() + c.cle.slice(1);
    await descendre(cle); await toucher(cle); await voir('Contenu'); await attendre(700); await photo('citation'); await retour();
  });
  await etape('corriger, puis annuler', async () => {
    await toucher('Corriger'); await voir('Rangé dans'); await photo('corriger');
    await ecrire('Titre', 'Titre corrige'); await clavierFerme(); await toucher('Enregistrer');
    await voir('Corrigé.'); await jusqua(async () => (await s.api('GET', `/api/documents/${elec.id}`)).corps.titre === 'Titre corrige');
    await photo('corrige'); await toucher('Annuler');
    await jusqua(async () => (await s.api('GET', `/api/documents/${elec.id}`)).corps.titre === elec.titre);
  });
  await etape('partager le PDF', async () => { await toucher('Partager'); await voir(/\.pdf|Quick Share|Partager|Sharing/i, 20_000); await attendre(800); await photo('partage'); await retour(); await voir('Corriger'); });
  await etape('hors ligne : relire un document ouvert', async () => {
    sh(`am force-stop ${APP}`); reseau(false); sh(`am start -W -n ${APP}/.MainActivity`);
    await voir(/Hors ligne/, 30_000); await photo('accueil-hors-ligne');
    await descendre(elec.titre); await toucher(elec.titre); await voir(/copie gardée/); await photo('document-hors-ligne');
    await toucher('Lire'); await voir('Contenu'); await attendre(1000); await photo('lecture-hors-ligne');
    assert.ok(!ecran().some((n) => /n’est pas sur ce téléphone/.test(n.texte)));
    reseau(true); await retour(); await retour();
  });
  await etape('plusieurs espaces : choisir, chercher, déplacer', async () => {
    assert.ok(!ecran().some((n) => /espace/i.test(n.texte)));
    const pro = (await s.api('POST', '/api/espaces', { nom: 'Pro' })).corps.find((e: any) => e.nom === 'Pro').id;
    const dans = async (e: number) => (await s.api('GET', `/api/documents?espaces=${e}`)).corps;
    sh(`am force-stop ${APP}`); sh(`am start -W -n ${APP}/.MainActivity`); await voir('Derniers documents', 30_000);
    await choisirPhotos('recente'); await voir('1 page prête'); await voir('Par défaut'); await toucher('Pro'); await photo('espace-lot');
    // Le choix tient hors ligne et après une fermeture.
    reseau(false); await toucher(/^Envoyer la page/); await voir(/injoignable/); sh(`am force-stop ${APP}`); reseau(true);
    sh(`am start -W -n ${APP}/.MainActivity`);
    await jusqua(async () => (await dans(pro)).total === 1, 60_000);
    await s.repos();
    // Un PDF part sans écran de préparation : l'app demande d'abord l'espace, et renoncer n'envoie rien.
    const choisirPdf = async () => {
      sh('input swipe 540 900 540 1600 200'); await toucher('PDF');
      for (let i = 0; ; i++) {
        await toucher(/^(Show roots|Afficher les racines)/, 20_000); await attendre(1200); await toucher(/^(Downloads|Téléchargements)$/);
        try { await toucher('contrat.pdf', 6000); break; } catch (e) { if (i === 2) throw e; }
      }
      await voir('Dans quel espace ?', 20_000);
    };
    await choisirPdf(); await photo('espace-pdf'); await toucher('Annuler'); await absent('Dans quel espace ?');
    assert.equal((await dans(pro)).total, 1);
    await choisirPdf(); await toucher('Pro'); await voir(/trouvé dans/, 30_000); await photo('espace-envoye');
    assert.equal((await dans(pro)).total, 2);
    await toucher('Voir mes documents');
    await toucher('Que cherchez-vous ?'); await clavierFerme(); await voir('Tous les espaces');
    await toucher('Pro'); await voir('2 documents'); await photo('espace-recherche');
    await toucher('Par défaut'); await voir(`${(await dans(1)).total} documents`); await toucher('Pro'); await voir('2 documents');
    const d = (await dans(pro)).documents[0]; await toucher(d.titre); await toucher('Corriger'); await descendre('Espace'); await descendre('Par défaut'); await photo('espace-corriger'); await toucher('Par défaut'); await toucher('Enregistrer');
    await jusqua(async () => (await dans(pro)).total === 1);
    await retour(); await retour(); await voir('Derniers documents');
  });
  const doute = (await documents()).documents.find((d) => d.etat === 'a_verifier');
  if (doute) await etape('répondre à un doute', async () => { sh('input swipe 540 800 540 1700 200'); await toucher(/à vérifier$/, 30_000); await voir('Corriger'); await photo('doute'); });
  await etape('téléphone retiré depuis le serveur', async () => {
    const [a] = (await s.api('GET', '/api/appareils')).corps.appareils;
    await s.api('DELETE', `/api/appareils/${a.id}`);
    sh(`am force-stop ${APP}`); sh(`am start -W -n ${APP}/.MainActivity`);
    await voir('Reliez ce téléphone à votre serveur', 30_000);
    ouvrirLien(await code()); await voir('Relier ce téléphone'); await photo('relier-de-nouveau'); await toucher('Annuler');
  });
  await etape('passer en anglais, écran par écran', async () => {
    ouvrirLien(await code()); await toucher('Relier ce téléphone'); await toucher('Réglages'); await photo('reglages');
    await toucher('Français'); await voir('Annuler'); await photo('langues'); await toucher('English'); await voir('Settings'); await photo('en-settings'); await retour();
    // L'accueil était déjà ouvert derrière : il doit changer aussi, sans perdre sa place.
    await voir('Latest documents'); await sansFrancais('accueil'); await photo('en-home');
    await toucher('Photos'); await retour(); await toucher('What are you looking for?'); await clavierFerme(); await voir('All spaces'); await voir(/^\d+ documents?$/); await sansFrancais('recherche'); await photo('en-search'); await retour();
    await descendre(elec.titre); await toucher(elec.titre); await voir('Read'); await voir('18 March 2026'); await sansFrancais('document'); await photo('en-document');
    await toucher('Correct'); await voir('Filed in'); await voir('2026-03-18'); await sansFrancais('corriger'); await photo('en-edit'); await retour(); await retour();
    if (doute) { sh('input swipe 540 800 540 1700 200'); await toucher(/to review$/, 30_000); await voir('Correct'); await sansFrancais('doute'); await photo('en-doubt'); await retour(); }
    // Le choix tient après un redémarrage, et l'erreur du serveur arrive en anglais.
    sh(`am force-stop ${APP}`); sh(`am start -W -n ${APP}/.MainActivity`); await voir('Latest documents', 30_000);
    await toucher('Settings'); await toucher('English'); await voir('Cancel'); await toucher('Français'); await voir('Réglages');
  });
  await etape('délier depuis les réglages', async () => {
    await toucher('Délier ce téléphone'); await toucher(/^DÉLIER$/i); await voir('Reliez ce téléphone à votre serveur');
    assert.equal((await s.api('GET', '/api/appareils')).corps.appareils.length, 0);
  });
  const plantages = adb('logcat', '-d', '-s', 'AndroidRuntime:E', 'ReactNativeJS:E', 'ReactNativeJS:W').toString().split('\n').filter((l) => l && !l.startsWith('---'));
  assert.deepEqual(plantages, [], 'erreurs de l’app');
  console.log('Tout passe.');
} finally { reseau(true); await s.app.close(); }
