import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { jour } from '../../core/src/shared/text.ts';
import { appeler, lire, type Agent } from './api.ts';
import { Alerte, Champ, copierTexte, Icone, messageDe, useAvis, usePage } from './common.tsx';
import { t } from './i18n.tsx';

/** Ce qu'il faut coller dans chaque application, et où. */
const configurer = (url: string, jeton: string) => {
  const json = (v: unknown) => JSON.stringify(v, null, 2), dans = (fichier: string) => t('À ajouter dans {fichier} :', { fichier });
  return {
    'Claude Code': { ou: t('À lancer dans un terminal :'), texte: `claude mcp add --transport http --scope user cartafol ${url} --header "Authorization: Bearer ${jeton}"` },
    'Claude Desktop': { ou: t('À ajouter dans {fichier}, qui s’ouvre depuis les réglages de l’application, page développeur. Node.js doit être installé.', { fichier: 'claude_desktop_config.json' }), texte: json({ mcpServers: { cartafol: { command: 'npx', args: ['-y', 'mcp-remote', url, ...(url.startsWith('http://') ? ['--allow-http'] : []), '--header', 'Authorization:${CARTAFOL}'], env: { CARTAFOL: `Bearer ${jeton}` } } } }) },
    Codex: { ou: dans('~/.codex/config.toml'), texte: `[mcp_servers.cartafol]\nurl = "${url}"\nhttp_headers = { "Authorization" = "Bearer ${jeton}" }` },
    Cursor: { ou: dans('~/.cursor/mcp.json'), texte: json({ mcpServers: { cartafol: { url, headers: { Authorization: `Bearer ${jeton}` } } } }) },
    [t('Une autre application')]: { ou: t('Adresse du serveur MCP (Streamable HTTP), et en-tête à envoyer :'), texte: `${url}\nAuthorization: Bearer ${jeton}` },
  } as Record<string, { ou: string; texte: string }>;
};

export const Agents = () => {
  usePage(t('Agents IA'));
  const client = useQueryClient(), avis = useAvis(), [nouveau, setNouveau] = useState<{ id: number; jeton: string } | null>(null);
  const { data, error } = useQuery({ queryKey: ['agents'], queryFn: lire<Agent[]>('/api/agents'), refetchInterval: nouveau ? 2000 : false });
  const [nom, setNom] = useState(''), [modifier, setModifier] = useState(true), [erreur, setErreur] = useState<string | null>(null), [app, setApp] = useState('Claude Code'), bloc = useRef<HTMLPreElement>(null);
  const relie = !!nouveau && !!data?.find((a) => a.id === nouveau.id)?.vu_le;
  useEffect(() => { if (nouveau) bloc.current?.focus(); }, [nouveau]);
  const relire = () => client.invalidateQueries({ queryKey: ['agents'] });
  const creer = async (e: FormEvent) => {
    e.preventDefault(); setErreur(null);
    try { setNouveau(await appeler('POST', '/api/agents', { nom, modifier })); setNom(''); void relire(); } catch (x) { setErreur(messageDe(x)); }
  };
  const retirer = async (id: number) => { try { await appeler('DELETE', `/api/agents/${id}`); if (nouveau?.id === id) setNouveau(null); } catch (e) { avis({ texte: messageDe(e), erreur: true }); } void relire(); };
  const configs = nouveau && configurer(`${location.origin}/mcp`, nouveau.jeton), config = configs?.[app];
  return <div className="etroit"><h1>{t('Relier un agent IA')}</h1><p className="chapeau">{t('Demandez un document à Claude, Codex ou un autre assistant : il le retrouve, le range ailleurs ou en ajoute un. Il passe par le protocole MCP.')}</p>
    {error && <Alerte>{messageDe(error)}</Alerte>}
    {data && <><section className="carte pile" aria-label={t('Liaison')}>
      {config ? <><Champ label={t('Votre application')}>{(p) => <select {...p} value={app} onChange={(e) => setApp(e.target.value)}>{Object.keys(configs).map((n) => <option key={n}>{n}</option>)}</select>}</Champ>
        <div className="pile serre"><p id="t-config">{config.ou}</p><pre ref={bloc} tabIndex={0} role="group" aria-labelledby="t-config" className="code">{config.texte}</pre></div>
        <p className="discret">{t('Ce texte contient le jeton d’accès, comme un mot de passe. Il ne sera plus affiché.')}</p>
        <div className="rangee"><button type="button" className="bouton plein" onClick={() => void copierTexte(config.texte).then((ok) => avis(ok ? { texte: t('Copié.') } : { texte: t('La copie a échoué. Sélectionnez le texte à la main.'), erreur: true }))}>{t('Copier')}</button><button type="button" className="bouton nu" onClick={() => setNouveau(null)}>{t('J’ai fini')}</button></div>
        {relie ? <p className="bien" role="status"><Icone nom="check" />{t('Votre agent est connecté.')}</p> : <p className="discret" role="status">{t('En attente de sa première connexion…')}</p>}</>
        : <form className="pile" onSubmit={(e) => void creer(e)}><Champ label={t('Nom de l’agent')} erreur={erreur} aide={t('Pour le reconnaître dans la liste, par exemple « Claude, ordinateur du bureau ».')}>{(p) => <input {...p} required maxLength={60} value={nom} onChange={(e) => setNom(e.target.value)} />}</Champ>
          <label className="bascule"><span><strong>{t('Peut modifier et ajouter des documents')}</strong><span className="discret">{t('Sinon, il peut seulement chercher et lire. Il ne peut jamais supprimer.')}</span></span><input type="checkbox" role="switch" checked={modifier} onChange={() => setModifier(!modifier)} /></label>
          <div><button className="bouton plein">{t('Créer l’accès')}</button></div></form>}
    </section>
    <section aria-labelledby="t-agents"><h2 id="t-agents">{t('Agents reliés')}</h2>{data.length ? <ul className="comptes">{data.map((a) => <li key={a.id}><span><strong>{a.nom}</strong><br /><span className="discret">{a.modifier ? t('Lit et modifie') : t('Lecture seule')}, {a.vu_le ? t('vu le {jour}', { jour: jour(a.vu_le) }) : t('jamais connecté')}</span></span><button type="button" className="bouton lienb" aria-label={t('Retirer {nom}', { nom: a.nom })} onClick={() => void retirer(a.id)}>{t('Retirer')}</button></li>)}</ul> : <p className="discret">{t('Aucun pour l’instant.')}</p>}
      <p className="discret">{t('Un agent relié voit tous les documents, dans tous les espaces. Ce qu’il lit est envoyé au service d’IA qui le fait marcher.')}</p></section></>}</div>;
};
