import { useQuery } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { useLocalSearchParams, useRouter } from 'expo-router';
import * as Sharing from 'expo-sharing';
import { useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';
import type { Fiche, Question, Resume } from '../../../../core/src/shared/contract.ts';
import { jour, lireMontant, majuscule, montant, typo } from '../../../../core/src/shared/text.ts';
import { t } from '../../logic/i18n.ts';
import { lireDate } from '../../logic/form.ts';
import { useCorriger, useDocument } from '../../document.ts';
import { appeler, Erreur, image, messageDe, telechargerPdf } from '../../native/api.ts';
import { Bouton, C, Ecran, Info, Saisie, Texte, Titre, useAvis } from '../../ui.tsx';

export default function FicheDocument() {
  const p = useLocalSearchParams<{ id: string; verifier?: string }>(), id = Number(p.id), r = useRouter(), avis = useAvis(), { data: d, error } = useDocument(id), [occupe, setOccupe] = useState(false), { corriger, poser } = useCorriger(id);
  const reste = useQuery({ queryKey: ['documents', 'a_verifier'], queryFn: () => appeler<{ documents: Resume[] }>('GET', '/api/documents?etat=a_verifier&limite=200'), enabled: !!p.verifier });
  // Les pages d'un document ouvert restent lisibles hors ligne.
  useEffect(() => { if (d && !d.horsLigne) for (const x of d.contenu.slice(0, 12)) { const s = image(x.id); void Image.prefetch([s.uri], { cachePolicy: 'disk', headers: s.headers }); } }, [d]);
  if (error) return <Ecran><Titre>{error instanceof Erreur && error.code === 404 ? t('Ce document n’existe plus') : t('Document indisponible')}</Titre><Info ton="erreur">{messageDe(error)}</Info></Ecran>;
  if (!d) return <Ecran>{null}</Ecran>;
  if (d.etat === 'en_cours') return <Ecran><Titre>{t('Classement en cours…')}</Titre><Texte discret style={{ marginTop: 10 }}>{t('Cette page se met à jour toute seule.')}</Texte></Ecran>;
  const partager = async () => { setOccupe(true); try { await Sharing.shareAsync(await telechargerPdf(d), { mimeType: 'application/pdf', UTI: 'com.adobe.pdf', dialogTitle: d.titre }); } catch (e) { avis({ texte: messageDe(e) }); } setOccupe(false); };
  const lieu = [d.domaine, d.espace].filter(Boolean).join(', ');
  const suivant = reste.data?.documents.find((x) => x.id !== id), autres = reste.data?.documents.filter((x) => x.id !== id).length ?? 0;
  return <Ecran droite={<Texte taille={15} discret>{p.verifier && d.etat === 'a_verifier' && autres ? t('Encore {n} à vérifier', { n: autres + 1 }) : t('{n} page|{n} pages', { n: d.pages })}</Texte>}
    pied={<View style={{ flexDirection: 'row', gap: 12 }}><Bouton genre="contour" titre={t('Corriger')} inactif={!!d.horsLigne} onPress={() => r.push(`/edit/${id}`)} style={{ flex: 1 }} /><Bouton icone="share" titre={t('Partager')} occupe={occupe} inactif={!!d.horsLigne} onPress={() => void partager()} style={{ flex: 1 }} /></View>}>
    <Pressable accessibilityRole="button" accessibilityLabel={t('Lire le document')} onPress={() => r.push(`/read/${id}`)} style={{ height: 230, marginHorizontal: -24, paddingTop: 20, alignItems: 'center', backgroundColor: C.lecteur, overflow: 'hidden' }}>
      <Image source={image(d.premiere_page)} style={{ width: 256, height: 360, backgroundColor: C.surface }} contentFit="cover" contentPosition="top" cachePolicy="disk" />
      <View style={{ position: 'absolute', right: 16, bottom: 14, minHeight: 44, justifyContent: 'center', paddingHorizontal: 20, borderRadius: 22, backgroundColor: C.encre }}><Texte gras taille={15} couleur="#FFFFFF">{t('Lire')}</Texte></View></Pressable>
    {d.horsLigne && <Info>{t('Hors ligne. Voici la copie gardée sur ce téléphone.')}</Info>}
    <Titre taille={26} style={{ marginTop: 18 }}>{typo(d.titre)}</Titre>
    <Texte discret style={{ marginTop: 6 }}>{d.emetteur ? t('{emetteur}, rangé dans {domaine}', { emetteur: d.emetteur, domaine: lieu }) : t('Rangé dans {domaine}', { domaine: lieu })}</Texte>
    {!!d.description && <Texte style={{ marginTop: 12 }}>{typo(d.description)}</Texte>}
    {d.question && !d.horsLigne ? <Doute key={`${d.question.sorte}${d.question.champ}`} q={d.question} id={id} corriger={corriger} poser={poser} /> : p.verifier && d.etat === 'classe' && <View style={{ marginTop: 18, padding: 18, gap: 12, borderRadius: 16, backgroundColor: '#DDF1E6' }}><Texte gras>{t('Document vérifié')}</Texte>{suivant ? <Bouton petit titre={t('Document suivant')} onPress={() => r.replace(`/document/${suivant.id}?verifier=1`)} /> : <Texte>{t('C’était le dernier.')}</Texte>}</View>}
    <View style={{ marginTop: 18, borderBottomWidth: 1, borderColor: C.trait }}>
      <Ligne k={t('Date du document')} v={d.date ? jour(d.date) : t('Sans date')} />
      {d.champs.map((c) => <Ligne key={c.id} k={majuscule(c.cle)} doute={!!c.probleme} v={c.nature === 'montant' && Number.isFinite(Number(c.valeur)) ? montant(c.valeur, c.citation) : c.nature === 'date' && lireDate(c.valeur) ? jour(c.valeur) : c.valeur}
        {...(c.citation && c.page && c.probleme !== 'citation introuvable' ? { voir: () => r.push({ pathname: '/read/[id]', params: { id: p.id, page: String(c.page), citation: c.citation! } }) } : {})} />)}</View>
    {d.champs.some((c) => c.citation) && <Texte taille={14} discret style={{ marginTop: 10 }}>{t('Touchez une valeur pour voir d’où elle vient.')}</Texte>}
  </Ecran>;
}
const Ligne = ({ k, v, voir, doute }: { k: string; v: string; voir?: () => void; doute?: boolean }) => <Pressable {...(voir ? { accessibilityRole: 'button' as const, accessibilityHint: t('Montre le passage dans le document') } : {})} disabled={!voir} onPress={voir} style={({ pressed }) => ({ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: 16, minHeight: 48, paddingVertical: 12, borderTopWidth: 1, borderColor: C.trait, opacity: pressed ? 0.6 : 1 })}><Texte discret style={{ flexShrink: 1 }}>{k}</Texte><Texte gras style={[{ textAlign: 'right', flexShrink: 1 }, doute && { backgroundColor: C.marque, paddingHorizontal: 4 }]}>{v}</Texte></Pressable>;

const Doute = ({ q, id, corriger, poser }: { q: Question; id: number } & Pick<ReturnType<typeof useCorriger>, 'corriger' | 'poser'>) => {
  const avis = useAvis(), [libre, setLibre] = useState(false), [saisi, setSaisi] = useState(''), [erreur, setErreur] = useState<string | null>(null), [occupe, setOccupe] = useState(false);
  const faire = async (f: () => Promise<unknown>) => { if (occupe) return; setOccupe(true); await f(); setOccupe(false); };
  const repondre = (v: string) => faire(() => corriger(q.sorte === 'date' ? { date: v || null } : q.sorte === 'emetteur' ? { emetteur: v } : { champs: [{ id: q.champ!, valeur: v }] }, t('C’est noté.')));
  const chiffre = q.sorte === 'champ' && q.choix.length > 1, saisir = q.sorte === 'date' ? t('Autre date') : q.sorte === 'emetteur' ? t('Écrire son nom') : t('Autre réponse');
  const valider = () => { const v = q.sorte === 'date' ? lireDate(saisi) : chiffre ? lireMontant(saisi) : saisi.trim(); if (!v) setErreur(q.sorte === 'date' ? t('Écrivez la date comme 18/03/2026.') : chiffre ? t('Écrivez un montant, par exemple 84,20.') : t('Écrivez une réponse.')); else void repondre(v); };
  const choix = (titre: string, onPress: () => void) => <Bouton key={titre} petit genre="blanc" titre={typo(titre)} inactif={occupe} onPress={onPress} style={{ borderColor: C.encre }} />, lien = (titre: string, onPress: () => void) => <Bouton key={titre} petit genre="nu" titre={titre} inactif={occupe} onPress={onPress} />;
  return <View style={{ marginTop: 20, padding: 20, borderRadius: 16, backgroundColor: C.marque }}><Titre taille={20}>{typo(q.question)}</Titre>{!!q.detail && <Texte style={{ marginTop: 6 }}>{typo(q.detail)}</Texte>}
    {libre ? <View style={{ marginTop: 14, gap: 12 }}><Saisie label={saisir} autoFocus value={saisi} onChangeText={setSaisi} erreur={erreur} onSubmitEditing={valider} keyboardType={chiffre ? 'decimal-pad' : 'default'} {...(q.sorte === 'date' ? { placeholder: t('18/03/2026') } : {})} /><View style={{ flexDirection: 'row', gap: 10 }}><Bouton petit titre={t('Valider')} occupe={occupe} onPress={valider} style={{ flex: 1, backgroundColor: C.encre }} />{lien(t('Annuler'), () => setLibre(false))}</View></View>
      : <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 14 }}>
        {q.choix.map((c) => choix(c.libelle, () => void repondre(c.valeur)))}
        {q.sorte === 'classement' && choix(t('Réessayer'), () => void faire(() => appeler<Fiche>('POST', `/api/documents/${id}/reclasser`).then(poser).catch((e) => avis({ texte: messageDe(e) }))))}
        {(q.sorte === 'classement' || q.sorte === 'libre') && choix(q.sorte === 'libre' ? t('C’est bon') : t('Laisser ainsi'), () => void faire(() => corriger({ verifie: true }, t('C’est noté.'))))}
        {['date', 'emetteur', 'champ'].includes(q.sorte) && lien(saisir, () => setLibre(true))}
        {q.sorte === 'date' && lien(t('Classer sans date'), () => void repondre(''))}
        {q.sorte === 'emetteur' && lien(t('Je ne sais pas'), () => void repondre(''))}</View>}</View>;
};
