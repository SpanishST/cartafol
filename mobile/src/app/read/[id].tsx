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
import { parseContent, type Segment } from '../../logic/content.ts';
import { useDocument } from '../../document.ts';
import { image, messageOf, downloadPdf } from '../../native/api.ts';
import { Button, IconButton, C, Screen, Info, FONTS, Txt, Heading, useToast, useGoBack, useTheme } from '../../ui.tsx';

export default function Reading() {
  useTheme();
  const p = useLocalSearchParams<{ id: string; page?: string; quote?: string }>(), { data: d, error } = useDocument(Number(p.id)), goBack = useGoBack(), toast = useToast();
  const [page, setPage] = useState(Math.max(1, Number(p.page) || 1)), [view, setView] = useState<'page' | 'content'>(p.quote ? 'content' : 'page'), [busy, setBusy] = useState(false);
  const n = d?.content.length ?? 1, c = d?.content[Math.min(page, n) - 1], i = Math.min(page, n);
  const share = async () => { if (!d) return; setBusy(true); try { await Sharing.shareAsync(await downloadPdf(d), { mimeType: 'application/pdf', UTI: 'com.adobe.pdf', dialogTitle: d.title }); } catch (e) { toast({ text: messageOf(e) }); } setBusy(false); };
  return <Screen dark back={false} scrolls={false} footer={<View style={{ flexDirection: 'row', gap: 12 }}>{n > 1 && <><Button small iconOnly variant="outlineWhite" icon="arrow" title={t('Previous page')} inactive={i === 1} onPress={() => setPage(i - 1)} style={{ width: 64 }} /><Button small iconOnly variant="outlineWhite" icon="next" title={t('Next page')} inactive={i === n} onPress={() => setPage(i + 1)} style={{ width: 64 }} /></>}<Button small variant="white" title={t('Share')} busy={busy} inactive={!!d?.offline} onPress={() => void share()} style={{ flex: 1 }} /></View>}>
    <StatusBar style="light" />
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 24 }}><IconButton name="close" label={t('Close')} color="#FFFFFF" onPress={goBack} /><Txt color="#FFFFFF">{t('{page} of {total}', { page: i, total: n })}</Txt></View>
    <View style={{ flexDirection: 'row', gap: 4, marginTop: 6, marginHorizontal: 24, padding: 4, borderRadius: 14, backgroundColor: '#2A3330' }}>{(['page', 'content'] as const).map((v) => <Pressable key={v} accessibilityRole="tab" accessibilityState={{ selected: view === v }} onPress={() => setView(v)} style={{ flex: 1, minHeight: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 10, backgroundColor: view === v ? '#FFFFFF' : 'transparent' }}><Txt bold color={view === v ? '#14201C' : '#FFFFFF'}>{v === 'page' ? t('Page') : t('Text')}</Txt></Pressable>)}</View>
    {error && <View style={{ padding: 24 }}><Info tone="error">{messageOf(error)}</Info></View>}
    {c && (view === 'page' ? <PageZoom key={c.id} id={c.id} n={i} /> : <Content key={c.id} text={c.content} quote={i === Number(p.page) ? p.quote : undefined} />)}
  </Screen>;
}

/** Two fingers to zoom, one to move, a double tap to switch. */
const PageZoom = ({ id, n }: { id: number; n: number }) => {
  const e = useSharedValue(1), e0 = useSharedValue(1), x = useSharedValue(0), y = useSharedValue(0), x0 = useSharedValue(0), y0 = useSharedValue(0), l = useSharedValue(0), h = useSharedValue(0), [failed, setFailed] = useState(false), [attempt, setAttempt] = useState(0);
  const clamp = (v: number, side: number, k: number) => { 'worklet'; const m = (side * (k - 1)) / 2; return Math.min(m, Math.max(-m, v)); };
  const pinch = Gesture.Pinch().onStart(() => { e0.value = e.value; x0.value = x.value; y0.value = y.value; })
    .onUpdate((g) => { const k = Math.min(6, Math.max(1, e0.value * g.scale)), r = k / e0.value, fx = g.focalX - l.value / 2, fy = g.focalY - h.value / 2; e.value = k; x.value = clamp(fx - (fx - x0.value) * r, l.value, k); y.value = clamp(fy - (fy - y0.value) * r, h.value, k); });
  const drag = Gesture.Pan().maxPointers(1).onStart(() => { x0.value = x.value; y0.value = y.value; }).onUpdate((g) => { x.value = clamp(x0.value + g.translationX, l.value, e.value); y.value = clamp(y0.value + g.translationY, h.value, e.value); });
  const double = Gesture.Tap().numberOfTaps(2).onEnd((g) => { const k = e.value > 1 ? 1 : 2.5; x.value = withTiming(k === 1 ? 0 : clamp(-(g.x - l.value / 2) * (k - 1), l.value, k)); y.value = withTiming(k === 1 ? 0 : clamp(-(g.y - h.value / 2) * (k - 1), h.value, k)); e.value = withTiming(k); });
  const style = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }, { translateY: y.value }, { scale: e.value }] }));
  if (failed) return <View style={{ flex: 1, justifyContent: 'center', padding: 24, gap: 14 }}><Txt color="#FFFFFF" style={{ textAlign: 'center' }}>{t('The image of this page is not on this phone, and the server is not answering.')}</Txt><Button small variant="outlineWhite" title={t('Try again')} onPress={() => { setFailed(false); setAttempt(attempt + 1); }} /></View>;
  return <GestureDetector gesture={Gesture.Simultaneous(pinch, Gesture.Exclusive(double, drag))}><View style={{ flex: 1, marginTop: 14, overflow: 'hidden' }} onLayout={(v: LayoutChangeEvent) => { l.value = v.nativeEvent.layout.width; h.value = v.nativeEvent.layout.height; }}>
    <Animated.View style={[{ flex: 1 }, style]}><Image key={attempt} source={image(id)} style={{ flex: 1 }} contentFit="contain" cachePolicy="disk" allowDownscaling={false} accessibilityLabel={t('Page {page} of the document', { page: n })} onError={() => setFailed(true)} /></Animated.View></View></GestureDetector>;
};

const Line = ({ l, size = 16, bold }: { l: Segment[]; size?: number; bold?: boolean }) => <Text selectable style={{ fontFamily: bold ? FONTS.bold : FONTS.normal, fontSize: size, lineHeight: Math.round(size * 1.45), color: C.ink }}>{l.map((s, i) => <Text key={i} style={[s.bold && { fontFamily: FONTS.bold }, s.italic && { fontStyle: 'italic' }, s.struck && { textDecorationLine: 'line-through' }, s.highlighted && { backgroundColor: C.highlighted }]}>{s.t}</Text>)}</Text>;
const Content = ({ text, quote }: { text: string; quote: string | undefined }) => {
  const { blocks, target } = useMemo(() => parseContent(text, quote), [text, quote]), ref = useRef<ComponentRef<typeof ScrollView>>(null), done = useRef(false);
  return <ScrollView ref={ref} style={{ flex: 1, marginTop: 14, marginHorizontal: 24, borderRadius: 14, backgroundColor: C.surface }} contentContainerStyle={{ padding: 22, gap: 12 }}>
    {quote && target < 0 && <Info>{t('Passage to find: “{quote}”', { quote })}</Info>}
    {!blocks.length && <Txt muted>{t('Empty page')}</Txt>}
    {blocks.map((b, i) => <View key={i} onLayout={i === target ? (v) => { if (!done.current) { done.current = true; ref.current?.scrollTo({ y: Math.max(0, v.nativeEvent.layout.y - 120), animated: false }); } } : undefined}>
      {b.kind === 'title' ? <Heading size={b.level === 1 ? 21 : 18}>{b.segments.map((s, j) => <Text key={j} style={s.highlighted && { backgroundColor: C.highlighted }}>{s.t}</Text>)}</Heading>
        : b.kind === 'rule' ? <View style={{ height: 1, backgroundColor: C.line }} />
          : b.kind === 'text' ? <View style={{ flexDirection: 'row', gap: 8, paddingLeft: b.indent * 10 }}>{b.bullet && <Txt>{b.bullet}</Txt>}<View style={{ flex: 1 }}><Line l={b.segments} /></View></View>
            : <ScrollView horizontal={(b.rows[0]?.length ?? 0) > 3} contentContainerStyle={{ flexGrow: 1 }}><View style={{ flex: 1 }}>{b.rows.map((l, j) => <View key={j} style={{ flexDirection: 'row', borderBottomWidth: 1, borderColor: C.line }}>{l.map((s, k) => <View key={k} style={[{ paddingVertical: 7, paddingRight: 10 }, l.length > 3 ? { width: 120 } : { flex: 1 }]}><Line l={s} size={15} bold={j === 0} /></View>)}</View>)}</View></ScrollView>}
    </View>)}</ScrollView>;
};
