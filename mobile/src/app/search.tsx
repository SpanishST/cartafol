import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import type { Summary, Found } from '../../../core/src/shared/contract.ts';
import { formatDay, highlight } from '../../../core/src/shared/text.ts';
import { toggleSpace, validSpaces } from '../../../core/src/shared/spaces.ts';
import { useCategories, useSpaces } from '../document.ts';
import { t } from '../logic/i18n.ts';
import { call, messageOf } from '../native/api.ts';
import { IconButton, C, Screen, Info, FONTS, Chip, rich, Txt, Heading, useGoBack, useTheme, Thumbnail } from '../ui.tsx';
import { DocumentRow } from './index.tsx';

export default function Search() {
  useTheme();
  const goBack = useGoBack(), r = useRouter(), [typed, setTyped] = useState(''), [q, setQ] = useState(''), [category, setCategory] = useState<string | null>(null), categories = useCategories();
  const spaces = useSpaces(), [wanted, setWanted] = useState<number[]>([]), numbers = spaces.map((e) => e.id), chosen = validSpaces(wanted, numbers), within = chosen.join();
  const filter: Record<string, string> = { ...(category ? { category } : {}), ...(within ? { spaces: within } : {}) };
  const found = useQuery({ queryKey: ['search', q, category, within], enabled: !!q, placeholderData: keepPreviousData, queryFn: () => call<{ by_meaning: boolean; results: Found[] }>('GET', `/api/search?${new URLSearchParams({ q, limit: '20', ...filter })}`) });
  // No words: all the documents, to browse by category.
  const all = useQuery({ queryKey: ['documents', 'list', category, within], enabled: !q, placeholderData: keepPreviousData, queryFn: () => call<{ total: number; documents: Summary[] }>('GET', `/api/documents?${new URLSearchParams({ limit: '100', ...filter })}`) });
  const error = q ? found.error : all.error, n = q ? found.data?.results.length : all.data?.total;
  return <Screen back={false} stickyHeaderIndices={[0]}>
    {/* A plain view around it: a sticky header loses its row layout. */}
    <View><View style={{ flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 6, backgroundColor: C.background }}><IconButton name="arrow" label={t('Back')} onPress={goBack} /><TextInput accessibilityLabel={t('Search')} autoFocus value={typed} onChangeText={(v) => { setTyped(v); if (!v) setQ(''); }} onSubmitEditing={() => setQ(typed.trim())} returnKeyType="search" placeholder={t('A word, or a description')} placeholderTextColor={C.grey} style={{ flex: 1, minHeight: 50, paddingHorizontal: 16, borderWidth: 1.5, borderColor: C.accent, borderRadius: 14, backgroundColor: C.surface, fontFamily: FONTS.normal, fontSize: 16, color: C.ink }} /></View></View>
    {spaces.length > 0 && <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" style={{ marginHorizontal: -24, marginTop: 10 }} contentContainerStyle={{ gap: 8, paddingHorizontal: 24 }}><Chip title={t('All spaces')} active={!chosen.length} onPress={() => setWanted([])} />{spaces.map((e) => <Chip key={e.id} title={e.name} active={chosen.includes(e.id)} onPress={() => setWanted(toggleSpace(chosen, e.id, numbers))} />)}</ScrollView>}
    <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" style={{ marginHorizontal: -24, marginTop: 10 }} contentContainerStyle={{ gap: 8, paddingHorizontal: 24 }}><Chip title={t('All')} active={!category} onPress={() => setCategory(null)} />{categories.data?.filter((d) => d.documents).map((d) => <Chip key={d.id} title={d.name} active={d.name === category} onPress={() => setCategory(d.name)} />)}</ScrollView>
    <Heading size={19} style={{ marginTop: 22, marginBottom: 12 }} accessibilityLiveRegion="polite">{error ? t('The search failed') : n === undefined ? t('Searching…') : n ? t('{n} document|{n} documents', { n }) : t('No documents found')}</Heading>
    {error && <Info tone="error">{messageOf(error)}</Info>}
    {q && found.data && !found.data.by_meaning && <Info>{t('Exact word search only: the search model is not answering.')}</Info>}
    {q ? found.data?.results.map(({ document: d, page, excerpt }) => <Pressable key={d.id} accessibilityRole="button" onPress={() => r.push(`/document/${d.id}`)} style={({ pressed }) => ({ flexDirection: 'row', gap: 14, paddingVertical: 16, borderTopWidth: 1, borderColor: C.line, opacity: pressed ? 0.6 : 1 })}><Thumbnail page={d.first_page} w={44} h={60} />
      <View style={{ flex: 1, gap: 3 }}><Txt bold>{d.title}</Txt><Txt size={14} muted>{[d.sender, d.category, d.space, d.date && formatDay(d.date)].filter(Boolean).join(', ')}</Txt><Txt size={15} style={{ marginTop: 4 }}>{rich(t('Page {page}: “<e>excerpt</e>”', { page }), { e: () => highlight(excerpt, q).map((x, i) => (x.m ? <Text key={i} style={{ backgroundColor: C.highlighted }}>{x.t}</Text> : x.t)) })}</Txt></View></Pressable>)
      : all.data?.documents.map((d) => <DocumentRow key={d.id} d={d} />)}
    {!q && all.data && all.data.total > all.data.documents.length && <Txt size={15} muted style={{ marginTop: 12 }}>{t('Here are the 100 most recent. Search to find the others.')}</Txt>}
  </Screen>;
}
