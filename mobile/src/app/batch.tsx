import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { useEffect } from 'react';
import { Alert, Pressable, Switch, useWindowDimensions, View } from 'react-native';
import { useSpaces } from '../document.ts';
import { t } from '../logic/i18n.ts';
import { chosenSpace } from '../logic/spaces.ts';
import { lastSpace, rememberSpace } from '../native/api.ts';
import { draft, pagePath, send, queue, removePage, useBatches } from '../native/uploads.ts';
import { SpaceChoice } from '../space.tsx';
import { Button, C, Screen, Icon, Txt, Heading, useTheme } from '../ui.tsx';
import { useAdd } from './index.tsx';

export default function Batch() {
  useTheme();
  const r = useRouter(), add = useAdd(), l = draft(useBatches()), spaces = useSpaces(), { width } = useWindowDimensions(), side = Math.floor((width - 48 - 36) / 3);
  useEffect(() => { if (!l) r.dismissTo('/'); }, [l, r]);
  if (!l) return null;
  const auto = l.splits === null, n = l.pages.length, splits = new Set(l.splits ?? []);
  const space = chosenSpace(spaces, l.space, lastSpace());
  const go = async () => { const { id } = l; r.replace(`/upload/${id}`); await send({ ...l, space }); };
  const file = (id: number) => { rememberSpace(id); void queue.keep({ ...l, space: id }); };
  const toggle = (c: number) => { if (!splits.delete(c)) splits.add(c); void queue.keep({ ...l, splits: [...splits].sort((a, b) => a - b) }); };
  const split = (v: boolean) => void queue.keep({ ...l, splits: v ? null : [] });
  const remove = (i: number) => Alert.alert(t('Remove page {page}?', { page: i + 1 }), undefined, [{ text: t('Cancel'), style: 'cancel' }, { text: t('Remove'), style: 'destructive', onPress: () => void removePage(l, i) }]);
  const discardAll = () => Alert.alert(t('Delete everything?'), t('This page is not on the server yet.|These {n} pages are not on the server yet.', { n }), [{ text: t('Keep'), style: 'cancel' }, { text: t('Delete##pages'), style: 'destructive', onPress: () => void queue.remove(l.id) }]);
  const page = (i: number, w: number, h: number) => <Pressable accessibilityRole="button" accessibilityLabel={t('Page {page}, tap to remove it', { page: i + 1 })} onPress={() => remove(i)}><Image source={pagePath(l.pages[i]!.file)} style={{ width: w, height: h, backgroundColor: C.surface, borderWidth: 1, borderColor: C.line }} contentFit="cover" contentPosition="top" recyclingKey={l.pages[i]!.file} />
    <View style={{ position: 'absolute', top: 4, right: 4, width: 24, height: 24, borderRadius: 12, backgroundColor: C.ink, alignItems: 'center', justifyContent: 'center' }}><Icon name="close" size={14} color={C.onInk} /></View></Pressable>;
  return <Screen right={<Button small variant="plain" title={t('Delete all')} onPress={discardAll} style={{ marginRight: -16 }} />} footer={<Button icon="upload" title={auto ? t('Send the page|Send the {n} pages', { n }) : t('Send {n} document|Send {n} documents', { n: splits.size + 1 })} onPress={() => void go()} />}>
    <Heading>{t('{n} page ready|{n} pages ready', { n })}</Heading>
    {spaces.length > 0 && <View style={{ marginTop: 16 }}><SpaceChoice spaces={spaces} chosen={space} choose={file} /></View>}
    {n > 1 && <Pressable accessibilityRole="switch" accessibilityLabel={t('Split automatically')} accessibilityState={{ checked: auto }} onPress={() => split(!auto)} style={{ flexDirection: 'row', alignItems: 'center', gap: 16, marginTop: 16, paddingVertical: 14, borderTopWidth: 1, borderBottomWidth: 1, borderColor: C.line }}><View style={{ flex: 1 }}><Txt bold>{t('Split automatically')}</Txt><Txt size={14} muted>{t('The server finds each document')}</Txt></View>
      <View importantForAccessibility="no-hide-descendants"><Switch value={auto} onValueChange={split} trackColor={{ true: C.filled, false: C.border }} thumbColor="#FFFFFF" /></View></Pressable>}
    {auto ? <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 18, marginTop: 24 }}>{l.pages.map((p, i) => <View key={p.file} style={{ alignItems: 'center', gap: 6 }}>{page(i, side, side * 1.35)}<Txt size={14} muted>{t('Page {page}', { page: i + 1 })}</Txt></View>)}
      <Pressable accessibilityRole="button" onPress={add.scanner} style={{ width: side, height: side * 1.35, alignItems: 'center', justifyContent: 'center', gap: 6, borderWidth: 1.5, borderStyle: 'dashed', borderColor: C.border }}><Icon name="plus" size={24} /><Txt bold size={15}>{t('Add')}</Txt></Pressable></View>
      : <View style={{ marginTop: 12 }}>{l.pages.map((p, i) => <View key={p.file}>{i > 0 && <Pressable accessibilityRole="switch" accessibilityState={{ checked: splits.has(i + 1) }} accessibilityLabel={t('New document at page {page}', { page: i + 1 })} onPress={() => toggle(i + 1)} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 46, paddingHorizontal: 8, marginVertical: 2, borderRadius: 8, backgroundColor: splits.has(i + 1) ? C.highlighted : 'transparent' }}><Icon name="cut" size={18} /><Txt bold={splits.has(i + 1)} size={15}>{splits.has(i + 1) ? t('New document') : t('Split here')}</Txt></Pressable>}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>{page(i, 64, 84)}<Txt>{t('Page {page}', { page: i + 1 })}</Txt></View></View>)}<Button variant="outline" icon="plus" title={t('Add pages')} onPress={add.scanner} style={{ marginTop: 20 }} /></View>}
  </Screen>;
}
