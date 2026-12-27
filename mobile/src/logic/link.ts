/** À quel serveur ce téléphone est relié. */
export type Liaison = { serveur: string; jeton: string; id: number };

/** « 192.168.1.5:8080 » ou « https://papiers.maison.lan/ » devient une adresse complète, sans chemin. */
export const lireAdresse = (saisie: string): string | null => {
  const t = saisie.trim().replace(/\s/g, '');
  if (!t) return null;
  const locale = /^(\d{1,3}(\.\d{1,3}){3}|[^/:.]+)(:\d+)?(\/|$)/.test(t) || /^[^/:]+:\d+(\/|$)/.test(t);
  const m = /^(https?):\/\/([^/?#@\s]+)(?=[/?#]|$)/i.exec(/^https?:\/\//i.test(t) ? t : `${locale ? 'http' : 'https'}://${t}`);
  return m && /^[^:]+(:\d{1,5})?$|^\[[\da-f:]+\](:\d{1,5})?$/i.test(m[2]!) ? `${m[1]!.toLowerCase()}://${m[2]!.toLowerCase()}` : null;
};

/** Lit le code affiché par la page « Téléphones » : cartafol://link?serveur=…&code=… */
export const lireCode = (lu: string): { serveur: string; code: string } | null => {
  const m = /^cartafol:\/\/\/?link\/?\?(.+)$/.exec(lu.trim());
  if (!m) return null;
  const p: Record<string, string> = {};
  for (const x of m[1]!.split('&')) { const [k, ...v] = x.split('='); try { p[k!] = decodeURIComponent(v.join('=')); } catch { return null; } }
  const serveur = /^https?:\/\//.test(p.serveur ?? '') ? lireAdresse(p.serveur!) : null;
  return serveur && p.code && /^[\w-]{10,100}$/.test(p.code) ? { serveur, code: p.code } : null;
};
