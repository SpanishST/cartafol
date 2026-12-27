import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { useEffect } from 'react';
import { Alert, Pressable, Switch, useWindowDimensions, View } from 'react-native';
import { useEspaces } from '../document.ts';
import { t } from '../logic/i18n.ts';
import { espaceChoisi } from '../logic/spaces.ts';
import { dernierEspace, retenirEspace } from '../native/api.ts';
import { brouillon, cheminPage, envoyer, file, retirerPage, useLots } from '../native/uploads.ts';
import { ChoixEspace } from '../space.tsx';
import { Bouton, C, Ecran, Icone, Texte, Titre } from '../ui.tsx';
import { useAjout } from './index.tsx';

export default function Lot() {
  const r = useRouter(), ajout = useAjout(), l = brouillon(useLots()), espaces = useEspaces(), { width } = useWindowDimensions(), cote = Math.floor((width - 48 - 36) / 3);
  useEffect(() => { if (!l) r.dismissTo('/'); }, [l, r]);
  if (!l) return null;
  const auto = l.coupes === null, n = l.pages.length, coupes = new Set(l.coupes ?? []);
  const espace = espaceChoisi(espaces, l.espace, dernierEspace());
  const partir = async () => { const { id } = l; r.replace(`/upload/${id}`); await envoyer({ ...l, espace }); };
  const ranger = (id: number) => { retenirEspace(id); void file.garder({ ...l, espace: id }); };
  const basculer = (c: number) => { if (!coupes.delete(c)) coupes.add(c); void file.garder({ ...l, coupes: [...coupes].sort((a, b) => a - b) }); };
  const separer = (v: boolean) => void file.garder({ ...l, coupes: v ? null : [] });
  const retirer = (i: number) => Alert.alert(t('Retirer la page {page} ?', { page: i + 1 }), undefined, [{ text: t('Annuler'), style: 'cancel' }, { text: t('Retirer'), style: 'destructive', onPress: () => void retirerPage(l, i) }]);
  const jeter = () => Alert.alert(t('Tout effacer ?'), t('Cette page n’est pas encore sur le serveur.|Ces {n} pages ne sont pas encore sur le serveur.', { n }), [{ text: t('Garder'), style: 'cancel' }, { text: t('Effacer'), style: 'destructive', onPress: () => void file.supprimer(l.id) }]);
  const page = (i: number, w: number, h: number) => <Pressable accessibilityRole="button" accessibilityLabel={t('Page {page}, toucher pour la retirer', { page: i + 1 })} onPress={() => retirer(i)}><Image source={cheminPage(l.pages[i]!.fichier)} style={{ width: w, height: h, backgroundColor: C.surface, borderWidth: 1, borderColor: C.trait }} contentFit="cover" contentPosition="top" recyclingKey={l.pages[i]!.fichier} />
    <View style={{ position: 'absolute', top: 4, right: 4, width: 24, height: 24, borderRadius: 12, backgroundColor: C.encre, alignItems: 'center', justifyContent: 'center' }}><Icone nom="close" taille={14} couleur="#FFFFFF" /></View></Pressable>;
  return <Ecran droite={<Bouton petit genre="nu" titre={t('Tout effacer')} onPress={jeter} style={{ marginRight: -16 }} />} pied={<Bouton icone="upload" titre={auto ? t('Envoyer la page|Envoyer les {n} pages', { n }) : t('Envoyer {n} document|Envoyer {n} documents', { n: coupes.size + 1 })} onPress={() => void partir()} />}>
    <Titre>{t('{n} page prête|{n} pages prêtes', { n })}</Titre>
    {espaces.length > 0 && <View style={{ marginTop: 16 }}><ChoixEspace espaces={espaces} choisi={espace} choisir={ranger} /></View>}
    {n > 1 && <Pressable accessibilityRole="switch" accessibilityLabel={t('Séparer automatiquement')} accessibilityState={{ checked: auto }} onPress={() => separer(!auto)} style={{ flexDirection: 'row', alignItems: 'center', gap: 16, marginTop: 16, paddingVertical: 14, borderTopWidth: 1, borderBottomWidth: 1, borderColor: C.trait }}><View style={{ flex: 1 }}><Texte gras>{t('Séparer automatiquement')}</Texte><Texte taille={14} discret>{t('Le serveur repère chaque document')}</Texte></View>
      <View importantForAccessibility="no-hide-descendants"><Switch value={auto} onValueChange={separer} trackColor={{ true: C.accent, false: C.bord }} thumbColor="#FFFFFF" /></View></Pressable>}
    {auto ? <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 18, marginTop: 24 }}>{l.pages.map((p, i) => <View key={p.fichier} style={{ alignItems: 'center', gap: 6 }}>{page(i, cote, cote * 1.35)}<Texte taille={14} discret>{t('Page {page}', { page: i + 1 })}</Texte></View>)}
      <Pressable accessibilityRole="button" onPress={ajout.scanner} style={{ width: cote, height: cote * 1.35, alignItems: 'center', justifyContent: 'center', gap: 6, borderWidth: 1.5, borderStyle: 'dashed', borderColor: C.bord }}><Icone nom="plus" taille={24} /><Texte gras taille={15}>{t('Ajouter')}</Texte></Pressable></View>
      : <View style={{ marginTop: 12 }}>{l.pages.map((p, i) => <View key={p.fichier}>{i > 0 && <Pressable accessibilityRole="switch" accessibilityState={{ checked: coupes.has(i + 1) }} accessibilityLabel={t('Nouveau document à la page {page}', { page: i + 1 })} onPress={() => basculer(i + 1)} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 46, paddingHorizontal: 8, marginVertical: 2, borderRadius: 8, backgroundColor: coupes.has(i + 1) ? C.marque : 'transparent' }}><Icone nom="cut" taille={18} /><Texte gras={coupes.has(i + 1)} taille={15}>{coupes.has(i + 1) ? t('Nouveau document') : t('Couper ici')}</Texte></Pressable>}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>{page(i, 64, 84)}<Texte>{t('Page {page}', { page: i + 1 })}</Texte></View></View>)}<Bouton genre="contour" icone="plus" titre={t('Ajouter des pages')} onPress={ajout.scanner} style={{ marginTop: 20 }} /></View>}
  </Ecran>;
}
