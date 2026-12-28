/** The server this phone is linked to. */
export type ServerLink = { server: string; token: string; id: number };

/** "192.168.1.5:8080" or "https://papers.home.lan/" becomes a full address, without a path. */
export const parseAddress = (input: string): string | null => {
  const t = input.trim().replace(/\s/g, '');
  if (!t) return null;
  const local = /^(\d{1,3}(\.\d{1,3}){3}|[^/:.]+)(:\d+)?(\/|$)/.test(t) || /^[^/:]+:\d+(\/|$)/.test(t);
  const m = /^(https?):\/\/([^/?#@\s]+)(?=[/?#]|$)/i.exec(/^https?:\/\//i.test(t) ? t : `${local ? 'http' : 'https'}://${t}`);
  return m && /^[^:]+(:\d{1,5})?$|^\[[\da-f:]+\](:\d{1,5})?$/i.test(m[2]!) ? `${m[1]!.toLowerCase()}://${m[2]!.toLowerCase()}` : null;
};

/** Reads the code shown on the "Phones" page: cartafol://link?server=…&code=… */
export const parseCode = (scanned: string): { server: string; code: string } | null => {
  const m = /^cartafol:\/\/\/?link\/?\?(.+)$/.exec(scanned.trim());
  if (!m) return null;
  const p: Record<string, string> = {};
  for (const x of m[1]!.split('&')) { const [k, ...v] = x.split('='); try { p[k!] = decodeURIComponent(v.join('=')); } catch { return null; } }
  const server = /^https?:\/\//.test(p.server ?? '') ? parseAddress(p.server!) : null;
  return server && p.code && /^[\w-]{10,100}$/.test(p.code) ? { server, code: p.code } : null;
};
