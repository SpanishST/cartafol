import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { createContext, Fragment, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View, type ScrollViewProps, type StyleProp, type TextInputProps, type TextProps, type TextStyle, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, G, Path, Rect } from 'react-native-svg';
import { LANGUAGES, LANGUAGE_MENU, splitTags } from '../../core/src/shared/i18n.ts';
import { typeset } from '../../core/src/shared/text.ts';
import { t } from './logic/i18n.ts';
import { changeLanguage, useLanguage } from './native/language.ts';
import { image } from './native/api.ts';
import { C, changeTheme, useThemeChoice, useTheme, type Theme } from './native/theme.ts';

export { C, useTheme };

export const FONTS = { title: 'BricolageGrotesque_600SemiBold', titleBold: 'BricolageGrotesque_700Bold', normal: 'InstrumentSans_400Regular', medium: 'InstrumentSans_500Medium', bold: 'InstrumentSans_600SemiBold' };

type T = TextProps & { bold?: boolean; muted?: boolean; size?: number; color?: string };
export const Txt = ({ bold, muted, size = 16, color, style, ...p }: T) => <Text {...p} style={[{ fontFamily: bold ? FONTS.bold : FONTS.normal, fontSize: size, lineHeight: Math.round(size * 1.4), color: color ?? (muted ? C.grey : C.ink) }, style]} />;
export const Heading = ({ size = 30, color = C.ink, style, ...p }: { size?: number; color?: string } & TextProps) => <Text accessibilityRole="header" {...p} style={[{ fontFamily: FONTS.title, fontSize: size, lineHeight: Math.round(size * 1.15), color: color, letterSpacing: size > 24 ? -0.3 : 0 }, style]} />;

const SHAPES = {
  settings: <><Path d="M4 8h8M18 8h2M4 16h2M12 16h8" /><Circle cx="15" cy="8" r="2.6" /><Circle cx="9" cy="16" r="2.6" /></>,
  search: <><Circle cx="11" cy="11" r="6.5" /><Path d="M16 16l4.500 4.500" /></>,
  plus: <Path d="M12 5v14M5 12h14" />, check: <Path d="M5 12.500l4.500 4.500L19 7.500" />, arrow: <Path d="M20 12H4.500M11 5.500L4.500 12l6.500 6.500" />, next: <Path d="M4 12h15.500M13 5.500l6.500 6.500-6.500 6.500" />, close: <Path d="M6 6l12 12M18 6L6 18" />,
  share: <><Circle cx="17.5" cy="5.5" r="2.5" /><Circle cx="6.5" cy="12" r="2.5" /><Circle cx="17.5" cy="18.5" r="2.5" /><Path d="M8.700 10.700l6.600-3.900M8.700 13.300l6.600 3.900" /></>,
  cut: <><Circle cx="6.5" cy="7" r="2.5" /><Circle cx="6.5" cy="17" r="2.5" /><Path d="M8.700 8.300L20 16M8.700 15.700L20 8" /></>,
  upload: <Path d="M12 16V5M7.500 9L12 4.500 16.500 9M5 19.500h14" />, flag: <Path d="M6 21V4h11l-2.500 4L17 12H6" />,
  photo: <><Rect x="4" y="5" width="16" height="14" rx="2" /><Circle cx="9" cy="10" r="1.6" /><Path d="M4.500 17l5-4.500 3.500 3 3-2.500 4 3.500" /></>,
  list: <Path d="M4 7h16M4 12h16M4 17h16" />,
  preview: <><Rect x="4" y="4.500" width="6" height="6" rx="1" /><Rect x="4" y="13.500" width="6" height="6" rx="1" /><Path d="M13.500 6h7M13.500 9h4.500M13.500 15h7M13.500 18h4.500" /></>,
  grid: <><Rect x="4" y="4" width="6.500" height="6.500" rx="1" /><Rect x="13.500" y="4" width="6.500" height="6.500" rx="1" /><Rect x="4" y="13.500" width="6.500" height="6.500" rx="1" /><Rect x="13.500" y="13.500" width="6.500" height="6.500" rx="1" /></>,
  files: <><Path d="M8 3h8l4 4v10H8z" /><Path d="M8 7H4v14h12v-4" /></>,
};
export type IconName = keyof typeof SHAPES;
export const Icon = ({ name, size = 22, color = C.ink }: { name: IconName; size?: number; color?: string }) => <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round">{SHAPES[name]}</Svg>;

const SIDE = 'M46 80L36.5 33Q35.5 16 50 16T63.5 33L54 80Z';
/** The same drawing as web/public/icon.svg. */
export const Logo = ({ size }: { size: number }) => <Svg width={size} height={size} viewBox="0 0 100 100" accessible={false}><Rect width={100} height={100} rx={22} fill="#2438B8" /><G transform="translate(8 6.32) scale(.84)"><Path d="M12 27Q12 19 20 19H39L48 28H80Q88 28 88 36V77Q88 85 80 85H20Q12 85 12 77Z" fill="#FFFFFF" />
  <G transform="translate(20 26.9) scale(.6)" fill="#2438B8" stroke="#FFFFFF" strokeWidth={3.2} strokeLinejoin="round">{[-50, 50, -25.5, 25.5].map((r) => <Path key={r} d={SIDE} transform={`rotate(${r} 50 80)`} />)}<Path d={SIDE} fill="#FFE45C" /><Path d="M33 73H67L61 86H39Z" /></G></G></Svg>;

type B = { title: string; onPress: () => void; variant?: 'filled' | 'ink' | 'outline' | 'plain' | 'danger' | 'white' | 'outlineWhite'; icon?: IconName; busy?: boolean; inactive?: boolean; style?: StyleProp<ViewStyle>; small?: boolean; /** Icon only: the title is just read aloud. */ iconOnly?: boolean };
export const Button = ({ title, onPress, variant = 'filled', icon, busy, inactive, style, small, iconOnly }: B) => {
  const color = variant === 'filled' || variant === 'danger' || variant === 'outlineWhite' ? '#FFFFFF' : variant === 'ink' ? C.onInk : C.ink;
  const background = { filled: C.filled, ink: C.ink, danger: C.danger, white: C.surface, outline: 'transparent', outlineWhite: 'transparent', plain: 'transparent' }[variant];
  return <Pressable accessibilityRole="button" accessibilityLabel={title} accessibilityState={{ disabled: !!(inactive || busy), busy: !!busy }} disabled={inactive || busy} onPress={onPress}
    style={({ pressed }) => [s.button, { minHeight: small ? 46 : 54, backgroundColor: background, opacity: inactive ? 0.5 : pressed ? 0.75 : 1 }, variant.startsWith('outline') && { borderColor: color }, style]}>
    {busy ? <ActivityIndicator color={color} /> : icon && <Icon name={icon} color={color} />}{!iconOnly && <Text style={[{ fontFamily: FONTS.bold, fontSize: small ? 15 : 16, color: color, textAlign: 'center', flexShrink: 1 }, variant === 'plain' && { textDecorationLine: 'underline' }]}>{title}</Text>}</Pressable>;
};
export const IconButton = ({ name, label, onPress, color }: { name: IconName; label: string; onPress: () => void; color?: string }) => <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={({ pressed }) => [s.round, pressed && { opacity: 0.6 }]}><Icon name={name} size={24} {...(color ? { color } : {})} /></Pressable>;
export const useGoBack = () => { const r = useRouter(); return () => { if (r.canGoBack()) r.back(); else r.replace('/'); }; };

/** A screen: top bar, scrolling content, buttons fixed at the bottom. */
export const Screen = ({ children, footer, back = true, right, dark, scrolls = true, ...p }: { children: ReactNode; footer?: ReactNode; back?: boolean; right?: ReactNode; dark?: boolean; scrolls?: boolean } & ScrollViewProps) => {
  const m = useSafeAreaInsets(), goBack = useGoBack();
  return <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: dark ? C.dark : C.background, paddingTop: m.top }}>
    {(back || right) && <View style={s.bar}>{back ? <IconButton name="arrow" label={t('Back')} onPress={goBack} {...(dark ? { color: '#FFFFFF' } : {})} /> : <View />}{right}</View>}
    {scrolls ? <ScrollView keyboardShouldPersistTaps="handled" {...p} contentContainerStyle={[{ paddingHorizontal: 24, paddingTop: back || right ? 4 : 16, paddingBottom: footer ? 16 : 32 + m.bottom }, p.contentContainerStyle]}>{children}</ScrollView> : <View style={{ flex: 1 }}>{children}</View>}
    {footer && <View style={{ paddingHorizontal: 24, paddingTop: 12, paddingBottom: Math.max(m.bottom, 12) + 8, gap: 12 }}>{footer}</View>}
  </KeyboardAvoidingView>;
};

export const Thumbnail = ({ page, w = 36, h = 48 }: { page: number; w?: number; h?: number }) => <Image source={image(page, w > 160 ? 480 : 160)} style={{ width: w, height: h, backgroundColor: C.surface, borderWidth: 1, borderColor: C.line }} contentFit="cover" contentPosition="top" cachePolicy="disk" accessible={false} />;

export const TextField = ({ label, error, help, style, ...p }: { label: string; error?: string | null | undefined; help?: string; style?: StyleProp<TextStyle> } & TextInputProps) => <View style={{ gap: 6 }}>
  <Txt bold size={15} accessible={false} importantForAccessibility="no">{label}</Txt>
  <TextInput accessibilityLabel={label} placeholderTextColor={C.grey} {...p} style={[s.input, { borderColor: C.border, backgroundColor: C.surface, color: C.ink }, error ? { borderColor: C.red } : null, style]} />
  {error ? <Txt size={14} color={C.red} accessibilityLiveRegion="polite">{typeset(error)}</Txt> : help ? <Txt size={14} muted>{typeset(help)}</Txt> : null}</View>;
export const Chip = ({ title, active, onPress }: { title: string; active: boolean; onPress: () => void }) => <Pressable accessibilityRole="button" accessibilityState={{ selected: active }} onPress={onPress} style={[s.chip, active ? { backgroundColor: C.ink, borderColor: C.ink } : { borderColor: C.border }]}><Text style={{ fontFamily: FONTS.medium, fontSize: 15, color: active ? C.onInk : C.ink }}>{title}</Text></Pressable>;
/** A question asked on top of the screen. Touching beside it means giving up. */
/** `done`: what is tapped applies at once, there is nothing to cancel. */
export const Question = ({ open, title, close, done, children }: { open: boolean; title: string; close: () => void; done?: boolean; children: ReactNode }) => <Modal visible={open} transparent animationType="fade" statusBarTranslucent onRequestClose={close}>
  <View style={{ flex: 1, justifyContent: 'center', padding: 24, backgroundColor: 'rgba(15,21,19,0.55)' }}><Pressable accessible={false} importantForAccessibility="no" onPress={close} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} />
    <View accessibilityViewIsModal style={{ maxHeight: '80%', padding: 22, gap: 16, borderRadius: 20, backgroundColor: C.dialog }}><Heading size={22}>{title}</Heading>
      <ScrollView keyboardShouldPersistTaps="handled" style={{ flexGrow: 0 }} contentContainerStyle={{ gap: 10 }}>{children}</ScrollView>
      <Button variant="plain" small title={done ? t('Done') : t('Cancel')} onPress={close} /></View></View>
</Modal>;
/** A button that opens the list: it can get long. */
export const LanguageChoice = () => {
  const l = useLanguage(), [open, setOpen] = useState(false);
  return <><Button variant="outline" small title={LANGUAGES[l].name} onPress={() => setOpen(true)} style={{ alignSelf: 'flex-start' }} />
    <Question open={open} title={t('Language')} close={() => setOpen(false)}>{LANGUAGE_MENU.map(({ code, name }) => <Button key={code} variant={code === l ? 'filled' : 'outline'} title={name} onPress={() => { setOpen(false); changeLanguage(code); }} />)}</Question></>;
};
export const ThemeChoice = () => {
  const choice = useThemeChoice(), names: Record<Theme, string> = { auto: t('Same as device'), light: t('Light##theme'), dark: t('Dark') };
  return <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>{(Object.keys(names) as Theme[]).map((c) => <Chip key={c} title={names[c]} active={c === choice} onPress={() => changeTheme(c)} />)}</View>;
};
/** Places elements in a translated sentence: <e>…</e> goes through `elements.e`. */
export const rich = (text: string, elements: Record<string, (content: string) => ReactNode>) => splitTags(text).map((x, i) => <Fragment key={i}>{x.tag ? elements[x.tag]!(x.t) : x.t}</Fragment>);
export const Info = ({ children, tone = 'info' }: { children: string; tone?: 'info' | 'error' }) => <View style={{ padding: 14, borderRadius: 12, marginVertical: 12, backgroundColor: tone === 'error' ? C.failedBackground : C.accentSoft }}><Txt size={15} color={tone === 'error' ? C.failed : C.ink} accessibilityLiveRegion="polite">{typeset(children)}</Txt></View>;
export const Progress = ({ value, label }: { value: number; label: string }) => <View accessibilityRole="progressbar" accessibilityLabel={label} accessibilityValue={{ min: 0, max: 100, now: Math.round(value * 100) }} style={{ height: 6, borderRadius: 3, backgroundColor: C.accentSoft, marginTop: 10, overflow: 'hidden' }}><View style={{ width: `${Math.round(value * 100)}%`, height: 6, borderRadius: 3, backgroundColor: C.accent }} /></View>;

// --- Short message at the bottom of the screen
type Toast = { text: string; action?: { title: string; run: () => void } };
const Context = createContext<(a: Toast) => void>(() => {});
export const useToast = () => useContext(Context);
export const ToastProvider = ({ children }: { children: ReactNode }) => {
  const [toast, set] = useState<(Toast & { n: number }) | null>(null), n = useRef(0), m = useSafeAreaInsets();
  useTheme();
  useEffect(() => { if (!toast) return; const m = setTimeout(() => set(null), toast.action ? 8000 : 5000); return () => clearTimeout(m); }, [toast]);
  return <Context.Provider value={(a) => set({ ...a, n: ++n.current })}>{children}
    {toast && <View accessibilityLiveRegion="polite" style={[s.toast, { bottom: m.bottom + 92, backgroundColor: C.ink }]}><Txt color={C.onInk} size={15} style={{ flex: 1 }}>{typeset(toast.text)}</Txt><Pressable accessibilityRole="button" hitSlop={12} onPress={() => { toast.action?.run(); set(null); }} style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: 6 }}><Txt bold color={C.onInk} size={15} style={{ textDecorationLine: 'underline' }}>{toast.action?.title ?? t('Close')}</Txt></Pressable></View>}
  </Context.Provider>;
};

const s = StyleSheet.create({
  button: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, paddingHorizontal: 16, paddingVertical: 8, borderRadius: 14, borderWidth: 1.5, borderColor: 'transparent' },
  round: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center', marginHorizontal: -12 },
  bar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 52, paddingHorizontal: 24 },
  input: { minHeight: 52, paddingHorizontal: 16, paddingVertical: 10, borderWidth: 1.5, borderRadius: 14, fontFamily: FONTS.normal, fontSize: 16 },
  chip: { minHeight: 44, paddingHorizontal: 16, justifyContent: 'center', borderWidth: 1.5, borderRadius: 22 },
  toast: { position: 'absolute', left: 16, right: 16, flexDirection: 'row', alignItems: 'center', gap: 12, paddingLeft: 18, paddingRight: 12, paddingVertical: 6, borderRadius: 14 },
});
