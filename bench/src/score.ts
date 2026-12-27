import type { Attendu } from './config.ts';
import type { Variante } from './documents.ts';
import { aplatir } from '@cartafol/core/harness.ts';
import type { Usage } from '@cartafol/core/engine.ts';
import type { Lecture } from './reading.ts';

export type Essai = { modele: string; document: string; variante: Variante; pages: number; usage: Usage; lecture: Lecture | null; erreur: string | null };
export type Note = { trouves: number; total: number; manques: string[] };

/** Dates et montants attendus retrouvés. Un document en échec compte comme entièrement raté. */
export const noter = (e: Essai, a: Attendu): Note => {
  const champs = e.lecture?.champs ?? [];
  const dates = new Set(champs.filter((c) => c.nature === 'date').map((c) => c.valeur));
  const montants = new Set(champs.filter((c) => c.nature === 'montant').map((c) => Number(c.valeur)));
  const manques = [...a.dates.filter((d) => !dates.has(d)), ...a.montants.filter((m) => !montants.has(Number(m)))];
  const total = a.dates.length + a.montants.length;
  return { trouves: total - manques.length, total, manques };
};

const pct = (n: number, d: number) => (d ? `${((100 * n) / d).toFixed(1).replace('.', ',')} %` : 'sans objet');
const mediane = (v: number[]) => { const t = [...v].sort((a, b) => a - b); return t.length ? t[Math.floor(t.length / 2)]! : 0; };

export type Bilan = { modele: string; trouves: number; total: number; ligne: string; manques: string[] };

export const bilan = (modele: string, essais: Essai[], attendus: Record<string, Attendu>): Bilan => {
  const scans = essais.filter((e) => e.variante === 'scan');
  const notes = scans.flatMap((e) => { const a = attendus[e.document]; return a?.verifie ? [{ e, a, n: noter(e, a) }] : []; });
  const somme = (l: { n: Note }[]) => l.reduce((s, x) => ({ trouves: s.trouves + x.n.trouves, total: s.total + x.n.total }), { trouves: 0, total: 0 });
  const { trouves, total } = somme(notes);
  const domaines = notes.filter((x) => x.e.lecture?.domaine === x.a.domaine).length;
  const emetteurs = notes.filter((x) => x.a.emetteur && x.e.lecture && aplatir(x.e.lecture.emetteur).includes(aplatir(x.a.emetteur))).length;
  const avecEmetteur = notes.filter((x) => x.a.emetteur).length;
  const champs = scans.flatMap((e) => e.lecture?.champs ?? []);
  const lus = scans.filter((e) => e.lecture);
  const pages = essais.reduce((s, e) => s + e.pages, 0);
  const cout = essais.reduce((s, e) => s + e.usage.cout, 0);
  const cellules = [
    modele, pct(trouves, total), pct(domaines, notes.length), pct(emetteurs, avecEmetteur),
    pct(champs.filter((c) => c.probleme).length, champs.length),
    `${lus.filter((e) => e.lecture!.pages.filter((p) => p.debut_document).length !== 1).length} sur ${lus.length}`,
    `${essais.filter((e) => e.erreur).length} sur ${essais.length}`,
    pages ? `${((1000 * cout) / pages).toFixed(2).replace('.', ',')} $` : 'sans objet',
    `${Math.round(mediane(lus.map((e) => e.usage.ms)) / 1000)} s`,
  ];
  return { modele, trouves, total, ligne: `| ${cellules.join(' | ')} |`, manques: notes.filter((x) => x.n.manques.length).map((x) => `${x.e.document} : ${x.n.manques.join(', ')}${x.e.erreur ? ` (échec : ${x.e.erreur})` : ''}`) };
};

/** Compare scan et photo Telegram sur les mêmes documents. */
export const comparerTelegram = (essais: Essai[], attendus: Record<string, Attendu>): { scan: Note; telegram: Note; documents: number } | null => {
  const tg = essais.filter((e) => e.variante === 'telegram' && attendus[e.document]?.verifie);
  const paires = tg.flatMap((t) => { const s = essais.find((e) => e.variante === 'scan' && e.document === t.document); return s ? [{ t, s, a: attendus[t.document]! }] : []; });
  if (!paires.length) return null;
  const cumul = (l: Note[]): Note => ({ trouves: l.reduce((s, n) => s + n.trouves, 0), total: l.reduce((s, n) => s + n.total, 0), manques: l.flatMap((n) => n.manques) });
  return { scan: cumul(paires.map((p) => noter(p.s, p.a))), telegram: cumul(paires.map((p) => noter(p.t, p.a))), documents: paires.length };
};

export const enPourcent = pct;
