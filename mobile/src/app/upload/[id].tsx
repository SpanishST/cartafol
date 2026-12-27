import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect } from 'react';
import { Alert, Pressable, View } from 'react-native';
import type { Envoi } from '../../../../core/src/shared/contract.ts';
import { raison } from '../../../../core/src/shared/text.ts';
import { enClair, t } from '../../logic/i18n.ts';
import { appeler, messageDe } from '../../native/api.ts';
import { file, lancer, useLots } from '../../native/uploads.ts';
import { Avancement, Bouton, C, Ecran, Icone, Info, Texte, Titre, useAvis, Vignette } from '../../ui.tsx';
import { useAjout } from '../index.tsx';

export default function SuiviEnvoi() {
  const { id } = useLocalSearchParams<{ id: string }>(), r = useRouter(), ajout = useAjout(), avis = useAvis(), client = useQueryClient(), l = useLots().find((x) => x.id === id);
  // Une fois reçu, c'est le serveur qui raconte la suite.
  const q = useQuery({ queryKey: ['envoi', id], queryFn: () => appeler<Envoi>('GET', `/api/envois/${id}`), enabled: !l || (l.etat === 'recu' && l.suivi), refetchInterval: (x) => (x.state.data?.etat === 'termine' || x.state.data?.etat === 'echec' ? false : 1500) }), e = q.data;
  useEffect(() => { if (e?.etat === 'termine') void client.invalidateQueries({ queryKey: ['documents'] }); }, [e?.etat, client]);
  const pied = <><Bouton titre={t('Scanner autre chose')} onPress={ajout.scanner} /><Bouton genre="contour" titre={t('Voir mes documents')} onPress={() => r.dismissTo('/')} /></>;

  if (l?.etat === 'refuse') return <Ecran pied={<><Bouton titre={t('Réessayer')} onPress={() => { void file.garder({ ...l, etat: 'attente', erreur: null }).then(lancer); }} /><Bouton genre="contour" titre={t('Supprimer ces pages')} onPress={() => Alert.alert(t('Supprimer ces pages ?'), t('Elles ne sont pas sur le serveur.'), [{ text: t('Garder'), style: 'cancel' }, { text: t('Supprimer'), style: 'destructive', onPress: () => { void file.supprimer(l.id); r.dismissTo('/'); } }])} /></>}><Titre>{t('Le serveur a refusé cet envoi')}</Titre><Info ton="erreur">{enClair(l.erreur)}</Info></Ecran>;
  if (l && l.etat !== 'recu') { const faites = l.pages.filter((p) => p.envoyee).length; return <Ecran pied={pied}><Titre>{t('Envoi de {n} page|Envoi de {n} pages', { n: l.pages.length })}</Titre><Texte discret style={{ marginTop: 10 }}>{t('Vous pouvez fermer l’app, l’envoi reprendra tout seul.')}</Texte><Avancement part={faites / l.pages.length} label={t('Envoi')} /><Texte taille={15} discret style={{ marginTop: 8 }}>{t('{page} sur {total}', { page: faites, total: l.pages.length })}</Texte>{l.erreur && <Info>{enClair(l.erreur)}</Info>}</Ecran>; }
  if (l && !l.suivi) return <Ecran pied={pied}><Titre>{t('Déjà enregistré')}</Titre><Texte style={{ marginTop: 12 }}>{t('Le serveur avait déjà ce fichier, rien n’a été ajouté.|Le serveur avait déjà ces fichiers, rien n’a été ajouté.', { n: l.doublons.length })}</Texte></Ecran>;

  const n = e?.documents.length ?? 0, reste = e && e.etat !== 'termine';
  return <Ecran pied={pied}>
    <Titre>{e?.etat === 'echec' ? t('La lecture a échoué') : n ? t('{trouves} dans votre page|{trouves} dans vos {n} pages', { trouves: t('{n} document trouvé|{n} documents trouvés', { n }), n: e!.pages }) : t('Bien reçu')}</Titre>
    {q.error && <Info ton="erreur">{messageDe(q.error)}</Info>}
    {e?.etat === 'echec' && <><Info ton="erreur">{e.erreur ?? ''}</Info><Texte discret>{t('Les pages sont gardées sur le serveur.')}</Texte><Bouton genre="contour" titre={t('Relancer la lecture')} style={{ marginTop: 16 }} onPress={() => void appeler<Envoi>('POST', `/api/envois/${id}/relancer`).then((x) => client.setQueryData(['envoi', id], x)).catch((x) => avis({ texte: messageDe(x) }))} /></>}
    {reste && e.etat !== 'echec' && <Texte discret style={{ marginTop: 10 }}>{t('Vous pouvez fermer l’app, le serveur termine seul.')}</Texte>}
    {e?.attente && <Info>{t('La lecture attend et reprendra toute seule : {raison}', { raison: e.attente })}</Info>}
    {e && !n && e.etat === 'en_cours' && <><Avancement part={e.pages ? e.pages_lues / e.pages : 0.05} label={t('Lecture')} /><Texte taille={15} discret style={{ marginTop: 8 }}>{e.pages ? t('Lecture, {n} page sur {total}|Lecture, {n} pages sur {total}', { n: e.pages_lues, total: e.pages }) : t('Préparation des pages')}</Texte></>}
    <View style={{ gap: 12, marginTop: 24 }}>{e?.documents.map((d) => { const pret = d.etat !== 'en_cours'; return <Pressable key={d.id} accessibilityRole="button" disabled={!pret} onPress={() => r.push(`/document/${d.id}`)} style={{ flexDirection: 'row', gap: 16, padding: 18, borderRadius: 18, backgroundColor: C.surface }}><Vignette page={d.premiere_page} l={66} h={90} />
      <View style={{ flex: 1, gap: 3 }}><Texte gras taille={17}>{pret ? d.titre : t('{n} page|{n} pages', { n: d.pages })}</Texte><Texte taille={15} discret>{pret ? [d.emetteur, t('{n} page|{n} pages', { n: d.pages })].filter(Boolean).join(', ') : t('Texte lu, classement en cours')}</Texte>
        {!pret ? <Avancement part={0.7} label={t('Classement')} /> : <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 6 }}>{d.etat === 'classe' ? <><Icone nom="check" taille={18} couleur={C.accent} /><Texte gras taille={15} couleur={C.accent}>{t('Classé dans {domaine}', { domaine: [d.domaine, d.espace].filter(Boolean).join(', ') })}</Texte></> : <Texte gras taille={15} style={{ backgroundColor: C.marque, paddingHorizontal: 6 }}>{d.raisons[0] ? raison(d.raisons[0]) : t('À vérifier')}</Texte>}</View>}</View></Pressable>; })}</View>
  </Ecran>;
}
