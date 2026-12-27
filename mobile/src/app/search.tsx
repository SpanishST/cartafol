import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import type { Resume, Trouve } from '../../../core/src/shared/contract.ts';
import { jour, marquer } from '../../../core/src/shared/text.ts';
import { basculerEspace, espacesValides } from '../../../core/src/shared/spaces.ts';
import { useDomaines, useEspaces } from '../document.ts';
import { t } from '../logic/i18n.ts';
import { appeler, messageDe } from '../native/api.ts';
import { BoutonIcone, C, Ecran, Info, P, Pastille, riche, Texte, Titre, useRetour, Vignette } from '../ui.tsx';
import { LigneDocument } from './index.tsx';

export default function Recherche() {
  const revenir = useRetour(), r = useRouter(), [saisi, setSaisi] = useState(''), [q, setQ] = useState(''), [domaine, setDomaine] = useState<string | null>(null), domaines = useDomaines();
  const espaces = useEspaces(), [voulus, setVoulus] = useState<number[]>([]), numeros = espaces.map((e) => e.id), choisis = espacesValides(voulus, numeros), dans = choisis.join();
  const filtre: Record<string, string> = { ...(domaine ? { domaine } : {}), ...(dans ? { espaces: dans } : {}) };
  const trouves = useQuery({ queryKey: ['recherche', q, domaine, dans], enabled: !!q, placeholderData: keepPreviousData, queryFn: () => appeler<{ sens: boolean; resultats: Trouve[] }>('GET', `/api/recherche?${new URLSearchParams({ q, limite: '20', ...filtre })}`) });
  // Sans mot : tous les documents, à parcourir par domaine.
  const tous = useQuery({ queryKey: ['documents', 'liste', domaine, dans], enabled: !q, placeholderData: keepPreviousData, queryFn: () => appeler<{ total: number; documents: Resume[] }>('GET', `/api/documents?${new URLSearchParams({ limite: '100', ...filtre })}`) });
  const erreur = q ? trouves.error : tous.error, n = q ? trouves.data?.resultats.length : tous.data?.total;
  return <Ecran retour={false} stickyHeaderIndices={[0]}>
    {/* Une vue simple autour : l'en-tête collant perd sa disposition en ligne. */}
    <View><View style={{ flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 6, backgroundColor: C.fond }}><BoutonIcone nom="arrow" label={t('Retour')} onPress={revenir} /><TextInput accessibilityLabel={t('Rechercher')} autoFocus value={saisi} onChangeText={(v) => { setSaisi(v); if (!v) setQ(''); }} onSubmitEditing={() => setQ(saisi.trim())} returnKeyType="search" placeholder={t('Un mot, ou une description')} placeholderTextColor={C.gris} style={{ flex: 1, minHeight: 50, paddingHorizontal: 16, borderWidth: 1.5, borderColor: C.accent, borderRadius: 14, backgroundColor: C.surface, fontFamily: P.normal, fontSize: 16, color: C.encre }} /></View></View>
    {espaces.length > 0 && <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" style={{ marginHorizontal: -24, marginTop: 10 }} contentContainerStyle={{ gap: 8, paddingHorizontal: 24 }}><Pastille titre={t('Tous les espaces')} actif={!choisis.length} onPress={() => setVoulus([])} />{espaces.map((e) => <Pastille key={e.id} titre={e.nom} actif={choisis.includes(e.id)} onPress={() => setVoulus(basculerEspace(choisis, e.id, numeros))} />)}</ScrollView>}
    <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" style={{ marginHorizontal: -24, marginTop: 10 }} contentContainerStyle={{ gap: 8, paddingHorizontal: 24 }}><Pastille titre={t('Tout')} actif={!domaine} onPress={() => setDomaine(null)} />{domaines.data?.filter((d) => d.documents).map((d) => <Pastille key={d.id} titre={d.nom} actif={d.nom === domaine} onPress={() => setDomaine(d.nom)} />)}</ScrollView>
    <Titre taille={19} style={{ marginTop: 22, marginBottom: 12 }} accessibilityLiveRegion="polite">{erreur ? t('La recherche a échoué') : n === undefined ? t('Recherche…') : n ? t('{n} document|{n} documents', { n }) : t('Aucun document trouvé')}</Titre>
    {erreur && <Info ton="erreur">{messageDe(erreur)}</Info>}
    {q && trouves.data && !trouves.data.sens && <Info>{t('Recherche par mots exacts seulement : le modèle de recherche ne répond pas.')}</Info>}
    {q ? trouves.data?.resultats.map(({ document: d, page, extrait }) => <Pressable key={d.id} accessibilityRole="button" onPress={() => r.push(`/document/${d.id}`)} style={({ pressed }) => ({ flexDirection: 'row', gap: 14, paddingVertical: 16, borderTopWidth: 1, borderColor: C.trait, opacity: pressed ? 0.6 : 1 })}><Vignette page={d.premiere_page} l={44} h={60} />
      <View style={{ flex: 1, gap: 3 }}><Texte gras>{d.titre}</Texte><Texte taille={14} discret>{[d.emetteur, d.domaine, d.espace, d.date && jour(d.date)].filter(Boolean).join(', ')}</Texte><Texte taille={15} style={{ marginTop: 4 }}>{riche(t('Page {page} : « <e>extrait</e> »', { page }), { e: () => marquer(extrait, q).map((x, i) => (x.m ? <Text key={i} style={{ backgroundColor: C.marque }}>{x.t}</Text> : x.t)) })}</Texte></View></Pressable>)
      : tous.data?.documents.map((d) => <LigneDocument key={d.id} d={d} />)}
    {!q && tous.data && tous.data.total > tous.data.documents.length && <Texte taille={15} discret style={{ marginTop: 12 }}>{t('Voici les 100 plus récents. Cherchez pour trouver les autres.')}</Texte>}
  </Ecran>;
}
