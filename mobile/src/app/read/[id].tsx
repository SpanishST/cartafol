import { useQueryClient } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { useLocalSearchParams } from 'expo-router';
import * as Sharing from 'expo-sharing';
import { StatusBar } from 'expo-status-bar';
import { useMemo, useRef, useState, type ComponentRef } from 'react';
import { Pressable, ScrollView, Text, View, type LayoutChangeEvent } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { t } from '../../logic/i18n.ts';
import { lireContenu, type Segment } from '../../logic/content.ts';
import { useDocument } from '../../document.ts';
import { image, messageDe, telechargerPdf } from '../../native/api.ts';
import { Bouton, BoutonIcone, C, Ecran, Info, P, Texte, Titre, useAvis, useRetour } from '../../ui.tsx';

export default function Lecture() {
  const p = useLocalSearchParams<{ id: string; page?: string; citation?: string }>(), { data: d, error } = useDocument(Number(p.id)), revenir = useRetour(), avis = useAvis();
  const [page, setPage] = useState(Math.max(1, Number(p.page) || 1)), [vue, setVue] = useState<'page' | 'contenu'>(p.citation ? 'contenu' : 'page'), [occupe, setOccupe] = useState(false);
  const n = d?.contenu.length ?? 1, c = d?.contenu[Math.min(page, n) - 1], i = Math.min(page, n);
  const partager = async () => { if (!d) return; setOccupe(true); try { await Sharing.shareAsync(await telechargerPdf(d), { mimeType: 'application/pdf', UTI: 'com.adobe.pdf', dialogTitle: d.titre }); } catch (e) { avis({ texte: messageDe(e) }); } setOccupe(false); };
  return <Ecran sombre retour={false} defile={false} pied={<View style={{ flexDirection: 'row', gap: 12 }}>{n > 1 && <><Bouton petit seul genre="contourBlanc" icone="arrow" titre={t('Page précédente')} inactif={i === 1} onPress={() => setPage(i - 1)} style={{ width: 64 }} /><Bouton petit seul genre="contourBlanc" icone="suivant" titre={t('Page suivante')} inactif={i === n} onPress={() => setPage(i + 1)} style={{ width: 64 }} /></>}<Bouton petit genre="blanc" titre={t('Partager')} occupe={occupe} inactif={!!d?.horsLigne} onPress={() => void partager()} style={{ flex: 1 }} /></View>}>
    <StatusBar style="light" />
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 24 }}><BoutonIcone nom="close" label={t('Fermer')} couleur="#FFFFFF" onPress={revenir} /><Texte couleur="#FFFFFF">{t('{page} sur {total}', { page: i, total: n })}</Texte></View>
    <View style={{ flexDirection: 'row', gap: 4, marginTop: 6, marginHorizontal: 24, padding: 4, borderRadius: 14, backgroundColor: '#2A3330' }}>{(['page', 'contenu'] as const).map((v) => <Pressable key={v} accessibilityRole="tab" accessibilityState={{ selected: vue === v }} onPress={() => setVue(v)} style={{ flex: 1, minHeight: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 10, backgroundColor: vue === v ? C.surface : 'transparent' }}><Texte gras couleur={vue === v ? C.encre : '#FFFFFF'}>{v === 'page' ? t('Page') : t('Contenu')}</Texte></Pressable>)}</View>
    {error && <View style={{ padding: 24 }}><Info ton="erreur">{messageDe(error)}</Info></View>}
    {c && (vue === 'page' ? <PageZoom key={c.id} id={c.id} n={i} /> : <Contenu key={c.id} texte={c.contenu} citation={i === Number(p.page) ? p.citation : undefined} />)}
  </Ecran>;
}

/** Deux doigts pour agrandir, un pour déplacer, deux touches pour basculer. */
const PageZoom = ({ id, n }: { id: number; n: number }) => {
  const e = useSharedValue(1), e0 = useSharedValue(1), x = useSharedValue(0), y = useSharedValue(0), x0 = useSharedValue(0), y0 = useSharedValue(0), l = useSharedValue(0), h = useSharedValue(0), [rate, setRate] = useState(false), [essai, setEssai] = useState(0);
  const borner = (v: number, cote: number, k: number) => { 'worklet'; const m = (cote * (k - 1)) / 2; return Math.min(m, Math.max(-m, v)); };
  const pince = Gesture.Pinch().onStart(() => { e0.value = e.value; x0.value = x.value; y0.value = y.value; })
    .onUpdate((g) => { const k = Math.min(6, Math.max(1, e0.value * g.scale)), r = k / e0.value, fx = g.focalX - l.value / 2, fy = g.focalY - h.value / 2; e.value = k; x.value = borner(fx - (fx - x0.value) * r, l.value, k); y.value = borner(fy - (fy - y0.value) * r, h.value, k); });
  const glisse = Gesture.Pan().maxPointers(1).onStart(() => { x0.value = x.value; y0.value = y.value; }).onUpdate((g) => { x.value = borner(x0.value + g.translationX, l.value, e.value); y.value = borner(y0.value + g.translationY, h.value, e.value); });
  const deux = Gesture.Tap().numberOfTaps(2).onEnd((g) => { const k = e.value > 1 ? 1 : 2.5; x.value = withTiming(k === 1 ? 0 : borner(-(g.x - l.value / 2) * (k - 1), l.value, k)); y.value = withTiming(k === 1 ? 0 : borner(-(g.y - h.value / 2) * (k - 1), h.value, k)); e.value = withTiming(k); });
  const style = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }, { translateY: y.value }, { scale: e.value }] }));
  if (rate) return <View style={{ flex: 1, justifyContent: 'center', padding: 24, gap: 14 }}><Texte couleur="#FFFFFF" style={{ textAlign: 'center' }}>{t('L’image de cette page n’est pas sur ce téléphone, et le serveur ne répond pas.')}</Texte><Bouton petit genre="contourBlanc" titre={t('Réessayer')} onPress={() => { setRate(false); setEssai(essai + 1); }} /></View>;
  return <GestureDetector gesture={Gesture.Simultaneous(pince, Gesture.Exclusive(deux, glisse))}><View style={{ flex: 1, marginTop: 14, overflow: 'hidden' }} onLayout={(v: LayoutChangeEvent) => { l.value = v.nativeEvent.layout.width; h.value = v.nativeEvent.layout.height; }}>
    <Animated.View style={[{ flex: 1 }, style]}><Image key={essai} source={image(id)} style={{ flex: 1 }} contentFit="contain" cachePolicy="disk" allowDownscaling={false} accessibilityLabel={t('Page {page} du document', { page: n })} onError={() => setRate(true)} /></Animated.View></View></GestureDetector>;
};

const Ligne = ({ l, taille = 16, gras }: { l: Segment[]; taille?: number; gras?: boolean }) => <Text selectable style={{ fontFamily: gras ? P.gras : P.normal, fontSize: taille, lineHeight: Math.round(taille * 1.45), color: C.encre }}>{l.map((s, i) => <Text key={i} style={[s.gras && { fontFamily: P.gras }, s.italique && { fontStyle: 'italic' }, s.barre && { textDecorationLine: 'line-through' }, s.marque && { backgroundColor: C.marque }]}>{s.t}</Text>)}</Text>;
const Contenu = ({ texte, citation }: { texte: string; citation: string | undefined }) => {
  const { blocs, vise } = useMemo(() => lireContenu(texte, citation), [texte, citation]), ref = useRef<ComponentRef<typeof ScrollView>>(null), fait = useRef(false);
  return <ScrollView ref={ref} style={{ flex: 1, marginTop: 14, marginHorizontal: 24, borderRadius: 14, backgroundColor: C.surface }} contentContainerStyle={{ padding: 22, gap: 12 }}>
    {citation && vise < 0 && <Info>{t('Passage à retrouver : « {citation} »', { citation })}</Info>}
    {!blocs.length && <Texte discret>{t('Page vide')}</Texte>}
    {blocs.map((b, i) => <View key={i} onLayout={i === vise ? (v) => { if (!fait.current) { fait.current = true; ref.current?.scrollTo({ y: Math.max(0, v.nativeEvent.layout.y - 120), animated: false }); } } : undefined}>
      {b.sorte === 'titre' ? <Titre taille={b.niveau === 1 ? 21 : 18}>{b.segments.map((s, j) => <Text key={j} style={s.marque && { backgroundColor: C.marque }}>{s.t}</Text>)}</Titre>
        : b.sorte === 'trait' ? <View style={{ height: 1, backgroundColor: C.trait }} />
          : b.sorte === 'texte' ? <View style={{ flexDirection: 'row', gap: 8, paddingLeft: b.retrait * 10 }}>{b.puce && <Texte>{b.puce}</Texte>}<View style={{ flex: 1 }}><Ligne l={b.segments} /></View></View>
            : <ScrollView horizontal={(b.lignes[0]?.length ?? 0) > 3} contentContainerStyle={{ flexGrow: 1 }}><View style={{ flex: 1 }}>{b.lignes.map((l, j) => <View key={j} style={{ flexDirection: 'row', borderBottomWidth: 1, borderColor: C.trait }}>{l.map((s, k) => <View key={k} style={[{ paddingVertical: 7, paddingRight: 10 }, l.length > 3 ? { width: 120 } : { flex: 1 }]}><Ligne l={s} taille={15} gras={j === 0} /></View>)}</View>)}</View></ScrollView>}
    </View>)}</ScrollView>;
};
