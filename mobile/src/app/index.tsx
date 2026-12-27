import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, RefreshControl, View } from 'react-native';
import type { Resume } from '../../../core/src/shared/contract.ts';
import { jour } from '../../../core/src/shared/text.ts';
import { useEspaces } from '../document.ts';
import { enClair, t } from '../logic/i18n.ts';
import { useLangue } from '../native/language.ts';
import { lireOuGarde, messageDe } from '../native/api.ts';
import { ajouterPages, brouillon, envoyerPdf, useLots } from '../native/uploads.ts';
import { choisirPdf, choisirPhotos, scannerPages } from '../native/scanner.ts';
import { useDemanderEspace } from '../space.tsx';
import { Bouton, BoutonIcone, C, Ecran, Icone, Info, Logo, P, Texte, Titre, useAvis, Vignette } from '../ui.tsx';

/** Ouvre le scanner, puis l'écran des pages prêtes. */
export const useAjout = () => {
  const r = useRouter(), avis = useAvis(), demanderEspace = useDemanderEspace(), [occupe, setOccupe] = useState(false);
  const faire = (f: () => Promise<void>) => { if (occupe) return; setOccupe(true); void f().catch((e) => avis({ texte: messageDe(e) })).finally(() => setOccupe(false)); };
  const pages = async (uris: string[]) => { if (!uris.length) return; await ajouterPages(uris); r.navigate('/batch'); };
  return { occupe,
    scanner: () => faire(async () => pages((await scannerPages()).pages)),
    photos: () => faire(async () => pages(await choisirPhotos())),
    pdf: () => faire(async () => { const l = await choisirPdf(); if (!l.length) return; const choix = await demanderEspace(); if (!choix) return; const ids = await envoyerPdf(l, choix.espace); if (ids.length === 1) r.push(`/upload/${ids[0]!}`); else avis({ texte: t('{n} PDF ajoutés à la file d’envoi.', { n: ids.length }) }); }) };
};
const Coin = ({ h, v }: { h: 'left' | 'right'; v: 'top' | 'bottom' }) => <View style={{ position: 'absolute', [h]: 0, [v]: 0, width: 34, height: 34, borderColor: '#FFFFFF', [`border${v === 'top' ? 'Top' : 'Bottom'}Width`]: 4, [`border${h === 'left' ? 'Left' : 'Right'}Width`]: 4, [`border${v === 'top' ? 'Top' : 'Bottom'}${h === 'left' ? 'Left' : 'Right'}Radius`]: 12 }} />;

export const LigneDocument = ({ d }: { d: Resume }) => { const r = useRouter(); return <Pressable accessibilityRole="button" onPress={() => r.push(`/document/${d.id}`)} style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 72, paddingVertical: 10, borderTopWidth: 1, borderColor: C.trait }, pressed && { opacity: 0.6 }]}>
  <Vignette page={d.premiere_page} /><View style={{ flex: 1 }}><Texte gras numberOfLines={1}>{d.titre}</Texte><Texte taille={14} discret numberOfLines={1}>{[d.domaine, d.espace, d.emetteur].filter(Boolean).join(', ')}</Texte></View><Texte taille={14} discret>{d.montant ?? (d.date ? jour(d.date) : '')}</Texte></Pressable>; };

export default function Accueil() {
  useLangue();
  // Prêts avant le premier envoi, et gardés pour le hors ligne.
  useEspaces();
  const r = useRouter(), ajout = useAjout(), lots = useLots(), b = brouillon(lots);
  const recents = useQuery({ queryKey: ['documents', 'recents'], queryFn: () => lireOuGarde<{ total: number; documents: Resume[] }>('recents', '/api/documents?limite=15'), refetchInterval: 20_000 });
  const doutes = useQuery({ queryKey: ['documents', 'doutes'], queryFn: () => lireOuGarde<{ total: number; documents: Resume[] }>('doutes', '/api/documents?etat=a_verifier&limite=1'), refetchInterval: 20_000 });
  const attente = lots.filter((l) => l.etat === 'attente'), refuses = lots.filter((l) => l.etat === 'refuse'), n = attente.reduce((x, l) => x + l.pages.length, 0), douteux = doutes.data?.documents[0];
  return <Ecran retour={false} refreshControl={<RefreshControl refreshing={false} onRefresh={() => { void recents.refetch(); void doutes.refetch(); }} />}>
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}><View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}><Logo taille={34} /><Titre taille={24} style={{ fontFamily: P.titreGras }}>Cartafol</Titre></View><BoutonIcone nom="reglages" label={t('Réglages')} onPress={() => r.push('/settings')} /></View>
    <Pressable accessibilityRole="button" accessibilityLabel={t('Scanner')} accessibilityHint={t('Une page, un dossier ou toute une pile')} onPress={ajout.scanner} style={({ pressed }) => ({ height: 300, marginTop: 8, padding: 26, borderRadius: 24, backgroundColor: C.accent, justifyContent: 'flex-end', opacity: pressed || ajout.occupe ? 0.85 : 1 })}>
      <View style={{ position: 'absolute', top: 26, left: 26, right: 26, height: 150 }}><Coin v="top" h="left" /><Coin v="top" h="right" /><Coin v="bottom" h="left" /><Coin v="bottom" h="right" /></View>
      <Titre taille={36} couleur="#FFFFFF">{t('Scanner')}</Titre><Texte couleur="#FFFFFF" style={{ marginTop: 4 }}>{t('Une page, un dossier ou toute une pile')}</Texte></Pressable>
    <View style={{ flexDirection: 'row', gap: 12, marginTop: 12 }}><Bouton petit genre="contour" icone="photo" titre={t('Photos')} onPress={ajout.photos} style={{ flex: 1 }} /><Bouton petit genre="contour" icone="files" titre="PDF" onPress={ajout.pdf} style={{ flex: 1 }} /></View>
    {b && <Carte titre={t('{n} page à envoyer|{n} pages à envoyer', { n: b.pages.length })} sous={t('Scannées, pas encore envoyées')} onPress={() => r.push('/batch')} />}
    {attente.length > 0 && <Carte titre={attente[0]!.erreur ? t('{n} page en attente d’envoi|{n} pages en attente d’envoi', { n }) : t('{n} page en cours d’envoi|{n} pages en cours d’envoi', { n })} sous={attente[0]!.erreur ? enClair(attente[0]!.erreur) : t('Vous pouvez fermer l’app')} onPress={() => r.push(`/upload/${attente[0]!.id}`)} />}
    {refuses.map((l) => <Carte key={l.id} titre={t('Un envoi a été refusé')} sous={enClair(l.erreur)} onPress={() => r.push(`/upload/${l.id}`)} />)}
    {douteux && <Carte marque titre={t('Un document à vérifier|{n} documents à vérifier', { n: doutes.data!.total })} sous={douteux.titre} onPress={() => r.push(`/document/${douteux.id}?verifier=1`)} />}
    <Pressable accessibilityRole="search" accessibilityLabel={t('Que cherchez-vous ?')} onPress={() => r.push('/search')} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 52, marginTop: 16, paddingHorizontal: 14, borderWidth: 1, borderColor: C.trait, borderRadius: 14, backgroundColor: C.surface }}><Icone nom="search" couleur={C.gris} /><Texte discret>{t('Que cherchez-vous ?')}</Texte></Pressable>
    <Titre taille={19} style={{ marginTop: 26, marginBottom: 10 }}>{t('Derniers documents')}</Titre>
    {recents.data?.horsLigne && <Info>{recents.data.documents.length ? t('Hors ligne. Voici les documents gardés sur ce téléphone.') : t('Hors ligne. Vos documents s’afficheront quand le serveur répondra.')}</Info>}
    {recents.error && <Info ton="erreur">{messageDe(recents.error)}</Info>}
    {recents.data?.documents.map((d) => <LigneDocument key={d.id} d={d} />)}
    {recents.data && !recents.data.horsLigne && !recents.data.documents.length && <Texte discret>{t('Aucun document pour l’instant. Scannez votre premier papier.')}</Texte>}
  </Ecran>;
}
const Carte = ({ titre, sous, onPress, marque }: { titre: string; sous: string; onPress: () => void; marque?: boolean }) => <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => ({ marginTop: 12, padding: 16, borderRadius: 14, backgroundColor: marque ? C.marque : C.surface, opacity: pressed ? 0.7 : 1 })}><Texte gras>{titre}</Texte><Texte taille={14} {...(marque ? {} : { discret: true })}>{sous}</Texte></Pressable>;
