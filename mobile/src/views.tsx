import { useRouter } from 'expo-router';
import { Pressable, useWindowDimensions, View } from 'react-native';
import type { Summary } from '../../core/src/shared/contract.ts';
import { formatDay } from '../../core/src/shared/text.ts';
import { VIEWS, type ListView } from '../../core/src/shared/views.ts';
import { t } from './logic/i18n.ts';
import { changeView, useView } from './native/view.ts';
import { C, Icon, Thumbnail, Txt } from './ui.tsx';

export const ViewChoice = () => {
  const view = useView(), names: Record<ListView, string> = { list: t('List##view'), preview: t('Preview##view'), grid: t('Grid##view') };
  return <View accessibilityLabel={t('View')} style={{ flexDirection: 'row', padding: 2, borderRadius: 13, backgroundColor: C.surface }}>{VIEWS.map((v) => <Pressable key={v} accessibilityRole="button" accessibilityLabel={names[v]} accessibilityState={{ selected: v === view }} onPress={() => changeView(v)} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 11, backgroundColor: v === view ? C.accentSoft : 'transparent' }}><Icon name={v} size={20} color={v === view ? C.ink : C.grey} /></Pressable>)}</View>;
};

const MARGIN = 24, GAP = 16;
export const DocumentList = ({ documents }: { documents: Summary[] }) => {
  const r = useRouter(), view = useView(), { width } = useWindowDimensions();
  const columns = Math.max(2, Math.floor((width - 2 * MARGIN + GAP) / (200 + GAP))), w = Math.floor((width - 2 * MARGIN - (columns - 1) * GAP) / columns);
  const open = (d: Summary) => () => r.push(`/document/${d.id}`), day = (d: Summary) => (d.date ? formatDay(d.date) : '');
  if (view === 'grid') return <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: GAP, rowGap: 22 }}>{documents.map((d) => <Pressable key={d.id} accessibilityRole="button" onPress={open(d)} style={({ pressed }) => ({ width: w, opacity: pressed ? 0.6 : 1 })}>
    <Thumbnail page={d.first_page} w={w} h={Math.round(w * 4 / 3)} /><Txt bold numberOfLines={2} style={{ marginTop: 8 }}>{d.title}</Txt><Txt size={14} muted numberOfLines={2}>{[d.category, d.space, day(d)].filter(Boolean).join(', ')}</Txt></Pressable>)}</View>;
  return <>{documents.map((d) => <Pressable key={d.id} accessibilityRole="button" onPress={open(d)} style={({ pressed }) => [{ flexDirection: 'row', gap: 14, borderTopWidth: 1, borderColor: C.line }, view === 'list' ? { alignItems: 'center', minHeight: 60, paddingVertical: 8 } : { paddingVertical: 14 }, pressed && { opacity: 0.6 }]}>
    {view === 'list' ? <><View style={{ flex: 1 }}><Txt bold numberOfLines={1}>{d.title}</Txt><Txt size={14} muted numberOfLines={1}>{[d.category, d.space, d.sender].filter(Boolean).join(', ')}</Txt></View><Txt size={14} muted>{day(d)}</Txt></>
      : <><Thumbnail page={d.first_page} w={60} h={80} /><View style={{ flex: 1, gap: 2 }}><Txt bold numberOfLines={2}>{d.title}</Txt><Txt size={14} muted numberOfLines={2}>{[d.sender, d.category, d.space, day(d)].filter(Boolean).join(', ')}</Txt>{!!d.description && <Txt size={14} numberOfLines={2}>{d.description}</Txt>}</View></>}</Pressable>)}</>;
};
