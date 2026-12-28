import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import type { Category, Summary, Found } from '../../../core/src/shared/contract.ts';
import { formatDay, highlight, nameContains, namesOf } from '../../../core/src/shared/text.ts';
import { toggleSpace, validSpaces } from '../../../core/src/shared/spaces.ts';
import { useCategories, useSpaces } from '../document.ts';
import { t } from '../logic/i18n.ts';
import { call, messageOf } from '../native/api.ts';
import { IconButton, C, Screen, Icon, Info, FONTS, Chip, Question, TextField, rich, Txt, Heading, useGoBack, useTheme, Thumbnail } from '../ui.tsx';
import { DocumentList, ViewChoice } from '../views.tsx';

/** From this many categories, a field finds one by its name. */
const MANY = 8;
const Option = ({ title, count, ticked, onPress }: { title: string; count?: number; ticked: boolean; onPress: () => void }) => <Pressable accessibilityRole="checkbox" accessibilityLabel={title} accessibilityState={{ checked: ticked }} onPress={onPress} style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 46, opacity: pressed ? 0.6 : 1 })}>
  <View style={{ width: 24, height: 24, alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, borderRadius: 7, borderColor: ticked ? C.ink : C.border, backgroundColor: ticked ? C.ink : 'transparent' }}>{ticked && <Icon name="check" size={16} color={C.onInk} />}</View>
  <Txt style={{ flex: 1 }}>{title}</Txt>{count !== undefined && <Txt size={14} muted>{count}</Txt>}</Pressable>;
/** One button that opens the list to tick: there can be thirty categories. Those without any document stay out. */
const CategoryFilter = ({ all, chosen, change }: { all: Category[]; chosen: string[]; change: (c: string[]) => void }) => {
  const [open, setOpen] = useState(false), [typed, setTyped] = useState(''), useful = all.filter((d) => d.documents || chosen.includes(d.name)), shown = useful.filter((d) => nameContains(d.name, typed));
  return <><Chip title={`${namesOf(chosen) || t('All categories')}  ▾`} active={chosen.length > 0} onPress={() => { setTyped(''); setOpen(true); }} />
    <Question open={open} done title={t('Filter by category')} close={() => setOpen(false)}>
      {useful.length >= MANY && <TextField label={t('Find a category')} value={typed} onChangeText={setTyped} />}
      {!typed.trim() && <Option title={t('All categories')} ticked={!chosen.length} onPress={() => change([])} />}
      {shown.map((d) => <Option key={d.id} title={d.name} count={d.documents} ticked={chosen.includes(d.name)} onPress={() => change(chosen.includes(d.name) ? chosen.filter((c) => c !== d.name) : [...chosen, d.name])} />)}
      {!shown.length && <Txt muted>{t('No category has this name.')}</Txt>}</Question></>;
};

export default function Search() {
  useTheme();
  const goBack = useGoBack(), r = useRouter(), [typed, setTyped] = useState(''), [q, setQ] = useState(''), [categories, setCategories] = useState<string[]>([]), all = useCategories();
  const spaces = useSpaces(), [wanted, setWanted] = useState<number[]>([]), numbers = spaces.map((e) => e.id), chosen = validSpaces(wanted, numbers), within = chosen.join();
  const params = (base: Record<string, string>) => { const p = new URLSearchParams(base); for (const c of categories) p.append('category', c); if (within) p.append('spaces', within); return p.toString(); };
  const found = useQuery({ queryKey: ['search', q, categories, within], enabled: !!q, placeholderData: keepPreviousData, queryFn: () => call<{ by_meaning: boolean; results: Found[] }>('GET', `/api/search?${params({ q, limit: '20' })}`) });
  // No words: all the documents, to browse by category.
  const list = useQuery({ queryKey: ['documents', 'list', categories, within], enabled: !q, placeholderData: keepPreviousData, queryFn: () => call<{ total: number; documents: Summary[] }>('GET', `/api/documents?${params({ limit: '100' })}`) });
  const error = q ? found.error : list.error, n = q ? found.data?.results.length : list.data?.total;
  return <Screen back={false} stickyHeaderIndices={[0]}>
    {/* A plain view around it: a sticky header loses its row layout. */}
    <View><View style={{ flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 6, backgroundColor: C.background }}><IconButton name="arrow" label={t('Back')} onPress={goBack} /><TextInput accessibilityLabel={t('Search')} autoFocus value={typed} onChangeText={(v) => { setTyped(v); if (!v) setQ(''); }} onSubmitEditing={() => setQ(typed.trim())} returnKeyType="search" placeholder={t('A word, or a description')} placeholderTextColor={C.grey} style={{ flex: 1, minHeight: 50, paddingHorizontal: 16, borderWidth: 1.5, borderColor: C.accent, borderRadius: 14, backgroundColor: C.surface, fontFamily: FONTS.normal, fontSize: 16, color: C.ink }} /></View></View>
    {spaces.length > 0 && <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" style={{ marginHorizontal: -24, marginTop: 10 }} contentContainerStyle={{ gap: 8, paddingHorizontal: 24 }}><Chip title={t('All spaces')} active={!chosen.length} onPress={() => setWanted([])} />{spaces.map((e) => <Chip key={e.id} title={e.name} active={chosen.includes(e.id)} onPress={() => setWanted(toggleSpace(chosen, e.id, numbers))} />)}</ScrollView>}
    {!!all.data?.length && <View style={{ flexDirection: 'row', marginTop: 10 }}><CategoryFilter all={all.data} chosen={categories} change={setCategories} /></View>}
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginTop: 18, marginBottom: 12, minHeight: 48 }}><Heading size={19} style={{ flexShrink: 1 }} accessibilityLiveRegion="polite">{error ? t('The search failed') : n === undefined ? t('Searching…') : n ? t('{n} document|{n} documents', { n }) : t('No documents found')}</Heading>{!q && !!n && <ViewChoice />}</View>
    {error && <Info tone="error">{messageOf(error)}</Info>}
    {q && found.data && !found.data.by_meaning && <Info>{t('Exact word search only: the search model is not answering.')}</Info>}
    {q ? found.data?.results.map(({ document: d, page, excerpt }) => <Pressable key={d.id} accessibilityRole="button" onPress={() => r.push(`/document/${d.id}`)} style={({ pressed }) => ({ flexDirection: 'row', gap: 14, paddingVertical: 16, borderTopWidth: 1, borderColor: C.line, opacity: pressed ? 0.6 : 1 })}><Thumbnail page={d.first_page} w={44} h={60} />
      <View style={{ flex: 1, gap: 3 }}><Txt bold>{d.title}</Txt><Txt size={14} muted>{[d.sender, d.category, d.space, d.date && formatDay(d.date)].filter(Boolean).join(', ')}</Txt><Txt size={15} style={{ marginTop: 4 }}>{rich(t('Page {page}: “<e>excerpt</e>”', { page }), { e: () => highlight(excerpt, q).map((x, i) => (x.m ? <Text key={i} style={{ backgroundColor: C.highlighted }}>{x.t}</Text> : x.t)) })}</Txt></View></Pressable>)
      : list.data && <DocumentList documents={list.data.documents} />}
    {!q && list.data && list.data.total > list.data.documents.length && <Txt size={15} muted style={{ marginTop: 12 }}>{t('Here are the 100 most recent. Search to find the others.')}</Txt>}
  </Screen>;
}
