import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { createContext, Fragment, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View, type ScrollViewProps, type StyleProp, type TextInputProps, type TextProps, type TextStyle, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, G, Path, Rect } from 'react-native-svg';
import { LANGUES, MENU_LANGUES, morceler } from '../../core/src/shared/i18n.ts';
import { typo } from '../../core/src/shared/text.ts';
import { t } from './logic/i18n.ts';
import { changerLangue, useLangue } from './native/language.ts';
import { image } from './native/api.ts';

export const C = { fond: '#EEF1F0', surface: '#FFFFFF', encre: '#14201C', gris: '#52605B', trait: '#D3DBD8', bord: '#7F8C87', accent: '#2438B8', accentDoux: '#E2E6FA', marque: '#FFE45C', sombre: '#0F1513', lecteur: '#DCE2E0', rouge: '#A3261B' };
export const P = { titre: 'BricolageGrotesque_600SemiBold', titreGras: 'BricolageGrotesque_700Bold', normal: 'InstrumentSans_400Regular', moyen: 'InstrumentSans_500Medium', gras: 'InstrumentSans_600SemiBold' };

type T = TextProps & { gras?: boolean; discret?: boolean; taille?: number; couleur?: string };
export const Texte = ({ gras, discret, taille = 16, couleur, style, ...p }: T) => <Text {...p} style={[{ fontFamily: gras ? P.gras : P.normal, fontSize: taille, lineHeight: Math.round(taille * 1.4), color: couleur ?? (discret ? C.gris : C.encre) }, style]} />;
export const Titre = ({ taille = 30, couleur = C.encre, style, ...p }: { taille?: number; couleur?: string } & TextProps) => <Text accessibilityRole="header" {...p} style={[{ fontFamily: P.titre, fontSize: taille, lineHeight: Math.round(taille * 1.15), color: couleur, letterSpacing: taille > 24 ? -0.3 : 0 }, style]} />;

const TRACES = {
  reglages: <><Path d="M4 8h8M18 8h2M4 16h2M12 16h8" /><Circle cx="15" cy="8" r="2.6" /><Circle cx="9" cy="16" r="2.6" /></>,
  search: <><Circle cx="11" cy="11" r="6.5" /><Path d="M16 16l4.500 4.500" /></>,
  plus: <Path d="M12 5v14M5 12h14" />, check: <Path d="M5 12.500l4.500 4.500L19 7.500" />, arrow: <Path d="M20 12H4.500M11 5.500L4.500 12l6.500 6.500" />, suivant: <Path d="M4 12h15.500M13 5.500l6.500 6.500-6.500 6.500" />, close: <Path d="M6 6l12 12M18 6L6 18" />,
  share: <><Circle cx="17.5" cy="5.5" r="2.5" /><Circle cx="6.5" cy="12" r="2.5" /><Circle cx="17.5" cy="18.5" r="2.5" /><Path d="M8.700 10.700l6.600-3.900M8.700 13.300l6.600 3.900" /></>,
  cut: <><Circle cx="6.5" cy="7" r="2.5" /><Circle cx="6.5" cy="17" r="2.5" /><Path d="M8.700 8.300L20 16M8.700 15.700L20 8" /></>,
  upload: <Path d="M12 16V5M7.500 9L12 4.500 16.500 9M5 19.500h14" />, flag: <Path d="M6 21V4h11l-2.500 4L17 12H6" />,
  photo: <><Rect x="4" y="5" width="16" height="14" rx="2" /><Circle cx="9" cy="10" r="1.6" /><Path d="M4.500 17l5-4.500 3.500 3 3-2.500 4 3.500" /></>,
  files: <><Path d="M8 3h8l4 4v10H8z" /><Path d="M8 7H4v14h12v-4" /></>,
};
export type NomIcone = keyof typeof TRACES;
export const Icone = ({ nom, taille = 22, couleur = C.encre }: { nom: NomIcone; taille?: number; couleur?: string }) => <Svg width={taille} height={taille} viewBox="0 0 24 24" fill="none" stroke={couleur} strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round">{TRACES[nom]}</Svg>;

const COTE = 'M46 80L36.5 33Q35.5 16 50 16T63.5 33L54 80Z';
/** Le même dessin que web/public/icon.svg. */
export const Logo = ({ taille }: { taille: number }) => <Svg width={taille} height={taille} viewBox="0 0 100 100" accessible={false}><Rect width={100} height={100} rx={22} fill={C.accent} /><G transform="translate(8 6.32) scale(.84)"><Path d="M12 27Q12 19 20 19H39L48 28H80Q88 28 88 36V77Q88 85 80 85H20Q12 85 12 77Z" fill="#FFFFFF" />
  <G transform="translate(20 26.9) scale(.6)" fill={C.accent} stroke="#FFFFFF" strokeWidth={3.2} strokeLinejoin="round">{[-50, 50, -25.5, 25.5].map((r) => <Path key={r} d={COTE} transform={`rotate(${r} 50 80)`} />)}<Path d={COTE} fill={C.marque} /><Path d="M33 73H67L61 86H39Z" /></G></G></Svg>;

type B = { titre: string; onPress: () => void; genre?: 'plein' | 'contour' | 'nu' | 'danger' | 'blanc' | 'contourBlanc'; icone?: NomIcone; occupe?: boolean; inactif?: boolean; style?: StyleProp<ViewStyle>; petit?: boolean; /** Icône seule : le titre est seulement lu. */ seul?: boolean };
export const Bouton = ({ titre, onPress, genre = 'plein', icone, occupe, inactif, style, petit, seul }: B) => {
  const couleur = genre === 'plein' || genre === 'danger' || genre === 'contourBlanc' ? '#FFFFFF' : C.encre;
  const fond = { plein: C.accent, danger: C.rouge, blanc: C.surface, contour: 'transparent', contourBlanc: 'transparent', nu: 'transparent' }[genre];
  return <Pressable accessibilityRole="button" accessibilityLabel={titre} accessibilityState={{ disabled: !!(inactif || occupe), busy: !!occupe }} disabled={inactif || occupe} onPress={onPress}
    style={({ pressed }) => [s.bouton, { minHeight: petit ? 46 : 54, backgroundColor: fond, opacity: inactif ? 0.5 : pressed ? 0.75 : 1 }, genre.startsWith('contour') && { borderColor: couleur }, style]}>
    {occupe ? <ActivityIndicator color={couleur} /> : icone && <Icone nom={icone} couleur={couleur} />}{!seul && <Text style={[{ fontFamily: P.gras, fontSize: petit ? 15 : 16, color: couleur, textAlign: 'center', flexShrink: 1 }, genre === 'nu' && { textDecorationLine: 'underline' }]}>{titre}</Text>}</Pressable>;
};
export const BoutonIcone = ({ nom, label, onPress, couleur }: { nom: NomIcone; label: string; onPress: () => void; couleur?: string }) => <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={({ pressed }) => [s.rond, pressed && { opacity: 0.6 }]}><Icone nom={nom} taille={24} {...(couleur ? { couleur } : {})} /></Pressable>;
export const useRetour = () => { const r = useRouter(); return () => { if (r.canGoBack()) r.back(); else r.replace('/'); }; };

/** Un écran : barre du haut, contenu qui défile, boutons fixés en bas. */
export const Ecran = ({ children, pied, retour = true, droite, sombre, defile = true, ...p }: { children: ReactNode; pied?: ReactNode; retour?: boolean; droite?: ReactNode; sombre?: boolean; defile?: boolean } & ScrollViewProps) => {
  const m = useSafeAreaInsets(), revenir = useRetour();
  return <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: sombre ? C.sombre : C.fond, paddingTop: m.top }}>
    {(retour || droite) && <View style={s.barre}>{retour ? <BoutonIcone nom="arrow" label={t('Retour')} onPress={revenir} {...(sombre ? { couleur: '#FFFFFF' } : {})} /> : <View />}{droite}</View>}
    {defile ? <ScrollView keyboardShouldPersistTaps="handled" {...p} contentContainerStyle={[{ paddingHorizontal: 24, paddingTop: retour || droite ? 4 : 16, paddingBottom: pied ? 16 : 32 + m.bottom }, p.contentContainerStyle]}>{children}</ScrollView> : <View style={{ flex: 1 }}>{children}</View>}
    {pied && <View style={{ paddingHorizontal: 24, paddingTop: 12, paddingBottom: Math.max(m.bottom, 12) + 8, gap: 12 }}>{pied}</View>}
  </KeyboardAvoidingView>;
};

export const Vignette = ({ page, l = 36, h = 48 }: { page: number; l?: number; h?: number }) => <Image source={image(page, l > 160 ? 480 : 160)} style={{ width: l, height: h, backgroundColor: C.surface, borderWidth: 1, borderColor: C.trait }} contentFit="cover" contentPosition="top" cachePolicy="disk" accessible={false} />;

export const Saisie = ({ label, erreur, aide, style, ...p }: { label: string; erreur?: string | null | undefined; aide?: string; style?: StyleProp<TextStyle> } & TextInputProps) => <View style={{ gap: 6 }}>
  <Texte gras taille={15} accessible={false} importantForAccessibility="no">{label}</Texte>
  <TextInput accessibilityLabel={label} placeholderTextColor={C.gris} {...p} style={[s.saisie, erreur ? { borderColor: C.rouge } : null, style]} />
  {erreur ? <Texte taille={14} couleur={C.rouge} accessibilityLiveRegion="polite">{typo(erreur)}</Texte> : aide ? <Texte taille={14} discret>{typo(aide)}</Texte> : null}</View>;
export const Pastille = ({ titre, actif, onPress }: { titre: string; actif: boolean; onPress: () => void }) => <Pressable accessibilityRole="button" accessibilityState={{ selected: actif }} onPress={onPress} style={[s.pastille, actif && { backgroundColor: C.encre, borderColor: C.encre }]}><Text style={{ fontFamily: P.moyen, fontSize: 15, color: actif ? '#FFFFFF' : C.encre }}>{titre}</Text></Pressable>;
/** Une question posée par-dessus l'écran. Toucher à côté revient à renoncer. */
export const Question = ({ ouverte, titre, fermer, children }: { ouverte: boolean; titre: string; fermer: () => void; children: ReactNode }) => <Modal visible={ouverte} transparent animationType="fade" statusBarTranslucent onRequestClose={fermer}>
  <View style={{ flex: 1, justifyContent: 'center', padding: 24, backgroundColor: 'rgba(15,21,19,0.55)' }}><Pressable accessible={false} importantForAccessibility="no" onPress={fermer} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} />
    <View accessibilityViewIsModal style={{ maxHeight: '80%', padding: 22, gap: 16, borderRadius: 20, backgroundColor: C.fond }}><Titre taille={22}>{titre}</Titre>
      <ScrollView style={{ flexGrow: 0 }} contentContainerStyle={{ gap: 10 }}>{children}</ScrollView>
      <Bouton genre="nu" petit titre={t('Annuler')} onPress={fermer} /></View></View>
</Modal>;
/** Un bouton qui ouvre la liste : elle peut devenir longue. */
export const ChoixLangue = () => {
  const l = useLangue(), [ouverte, setOuverte] = useState(false);
  return <><Bouton genre="contour" petit titre={LANGUES[l].nom} onPress={() => setOuverte(true)} style={{ alignSelf: 'flex-start' }} />
    <Question ouverte={ouverte} titre={t('Langue')} fermer={() => setOuverte(false)}>{MENU_LANGUES.map(({ code, nom }) => <Bouton key={code} genre={code === l ? 'plein' : 'contour'} titre={nom} onPress={() => { setOuverte(false); changerLangue(code); }} />)}</Question></>;
};
/** Place des éléments dans une phrase traduite : <e>…</e> passe par `elements.e`. */
export const riche = (texte: string, elements: Record<string, (contenu: string) => ReactNode>) => morceler(texte).map((x, i) => <Fragment key={i}>{x.balise ? elements[x.balise]!(x.t) : x.t}</Fragment>);
export const Info = ({ children, ton = 'info' }: { children: string; ton?: 'info' | 'erreur' }) => <View style={{ padding: 14, borderRadius: 12, marginVertical: 12, backgroundColor: ton === 'erreur' ? '#FBE9E7' : C.accentDoux }}><Texte taille={15} couleur={ton === 'erreur' ? '#7A1B12' : C.encre} accessibilityLiveRegion="polite">{typo(children)}</Texte></View>;
export const Avancement = ({ part, label }: { part: number; label: string }) => <View accessibilityRole="progressbar" accessibilityLabel={label} accessibilityValue={{ min: 0, max: 100, now: Math.round(part * 100) }} style={{ height: 6, borderRadius: 3, backgroundColor: C.accentDoux, marginTop: 10, overflow: 'hidden' }}><View style={{ width: `${Math.round(part * 100)}%`, height: 6, borderRadius: 3, backgroundColor: C.accent }} /></View>;

// --- Message bref en bas de l'écran
type Avis = { texte: string; action?: { titre: string; faire: () => void } };
const Contexte = createContext<(a: Avis) => void>(() => {});
export const useAvis = () => useContext(Contexte);
export const FournisseurAvis = ({ children }: { children: ReactNode }) => {
  const [avis, poser] = useState<(Avis & { n: number }) | null>(null), n = useRef(0), m = useSafeAreaInsets();
  useEffect(() => { if (!avis) return; const m = setTimeout(() => poser(null), avis.action ? 8000 : 5000); return () => clearTimeout(m); }, [avis]);
  return <Contexte.Provider value={(a) => poser({ ...a, n: ++n.current })}>{children}
    {avis && <View accessibilityLiveRegion="polite" style={[s.avis, { bottom: m.bottom + 92 }]}><Texte couleur="#FFFFFF" taille={15} style={{ flex: 1 }}>{typo(avis.texte)}</Texte><Pressable accessibilityRole="button" hitSlop={12} onPress={() => { avis.action?.faire(); poser(null); }} style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: 6 }}><Texte gras couleur="#FFFFFF" taille={15} style={{ textDecorationLine: 'underline' }}>{avis.action?.titre ?? t('Fermer')}</Texte></Pressable></View>}
  </Contexte.Provider>;
};

const s = StyleSheet.create({
  bouton: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, paddingHorizontal: 16, paddingVertical: 8, borderRadius: 14, borderWidth: 1.5, borderColor: 'transparent' },
  rond: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center', marginHorizontal: -12 },
  barre: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 52, paddingHorizontal: 24 },
  saisie: { minHeight: 52, paddingHorizontal: 16, paddingVertical: 10, borderWidth: 1.5, borderColor: C.bord, borderRadius: 14, backgroundColor: C.surface, fontFamily: P.normal, fontSize: 16, color: C.encre },
  pastille: { minHeight: 44, paddingHorizontal: 16, justifyContent: 'center', borderWidth: 1.5, borderColor: C.bord, borderRadius: 22 },
  avis: { position: 'absolute', left: 16, right: 16, flexDirection: 'row', alignItems: 'center', gap: 12, paddingLeft: 18, paddingRight: 12, paddingVertical: 6, borderRadius: 14, backgroundColor: C.encre },
});
