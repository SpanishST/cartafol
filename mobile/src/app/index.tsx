import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, RefreshControl, View } from 'react-native';
import type { Summary } from '../../../core/src/shared/contract.ts';
import { formatDay } from '../../../core/src/shared/text.ts';
import { useSpaces } from '../document.ts';
import { toText, t } from '../logic/i18n.ts';
import { useLanguage } from '../native/language.ts';
import { readOrKept, messageOf } from '../native/api.ts';
import { addPages, draft, sendPdf, useBatches } from '../native/uploads.ts';
import { choosePdf, choosePhotos, scannerPages } from '../native/scanner.ts';
import { useAskSpace } from '../space.tsx';
import { Button, IconButton, C, Screen, Icon, Info, Logo, FONTS, Txt, Heading, useToast, useTheme, Thumbnail } from '../ui.tsx';

/** Opens the scanner, then the screen with the pages ready to send. */
export const useAdd = () => {
  const r = useRouter(), toast = useToast(), askSpace = useAskSpace(), [busy, setBusy] = useState(false);
  const run = (f: () => Promise<void>) => { if (busy) return; setBusy(true); void f().catch((e) => toast({ text: messageOf(e) })).finally(() => setBusy(false)); };
  const pages = async (uris: string[]) => { if (!uris.length) return; await addPages(uris); r.navigate('/batch'); };
  return { busy,
    scanner: () => run(async () => pages((await scannerPages()).pages)),
    photos: () => run(async () => pages(await choosePhotos())),
    pdf: () => run(async () => { const l = await choosePdf(); if (!l.length) return; const choice = await askSpace(); if (!choice) return; const ids = await sendPdf(l, choice.space); if (ids.length === 1) r.push(`/upload/${ids[0]!}`); else toast({ text: t('{n} PDFs added to the upload queue.', { n: ids.length }) }); }) };
};
const Corner = ({ h, v }: { h: 'left' | 'right'; v: 'top' | 'bottom' }) => <View style={{ position: 'absolute', [h]: 0, [v]: 0, width: 34, height: 34, borderColor: '#FFFFFF', [`border${v === 'top' ? 'Top' : 'Bottom'}Width`]: 4, [`border${h === 'left' ? 'Left' : 'Right'}Width`]: 4, [`border${v === 'top' ? 'Top' : 'Bottom'}${h === 'left' ? 'Left' : 'Right'}Radius`]: 12 }} />;

export const DocumentRow = ({ d }: { d: Summary }) => { const r = useRouter(); return <Pressable accessibilityRole="button" onPress={() => r.push(`/document/${d.id}`)} style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 72, paddingVertical: 10, borderTopWidth: 1, borderColor: C.line }, pressed && { opacity: 0.6 }]}>
  <Thumbnail page={d.first_page} /><View style={{ flex: 1 }}><Txt bold numberOfLines={1}>{d.title}</Txt><Txt size={14} muted numberOfLines={1}>{[d.category, d.space, d.sender].filter(Boolean).join(', ')}</Txt></View><Txt size={14} muted>{d.amount ?? (d.date ? formatDay(d.date) : '')}</Txt></Pressable>; };

export default function Home() {
  useLanguage(); useTheme();
  // Ready before the first upload, and kept for offline use.
  useSpaces();
  const r = useRouter(), add = useAdd(), batches = useBatches(), b = draft(batches);
  const recent = useQuery({ queryKey: ['documents', 'recent'], queryFn: () => readOrKept<{ total: number; documents: Summary[] }>('recent', '/api/documents?limit=15'), refetchInterval: 20_000 });
  const doubts = useQuery({ queryKey: ['documents', 'doubts'], queryFn: () => readOrKept<{ total: number; documents: Summary[] }>('doubts', '/api/documents?status=to_review&limit=1'), refetchInterval: 20_000 });
  const waiting = batches.filter((l) => l.status === 'waiting'), refused = batches.filter((l) => l.status === 'refused'), n = waiting.reduce((x, l) => x + l.pages.length, 0), doubtful = doubts.data?.documents[0];
  return <Screen back={false} refreshControl={<RefreshControl colors={[C.accent]} progressBackgroundColor={C.surface} refreshing={false} onRefresh={() => { void recent.refetch(); void doubts.refetch(); }} />}>
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}><View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}><Logo size={34} /><Heading size={24} style={{ fontFamily: FONTS.titleBold }}>Cartafol</Heading></View><IconButton name="settings" label={t('Settings')} onPress={() => r.push('/settings')} /></View>
    <Pressable accessibilityRole="button" accessibilityLabel={t('Scan')} accessibilityHint={t('One page, a document or a whole pile')} onPress={add.scanner} style={({ pressed }) => ({ height: 300, marginTop: 8, padding: 26, borderRadius: 24, backgroundColor: C.filled, justifyContent: 'flex-end', opacity: pressed || add.busy ? 0.85 : 1 })}>
      <View style={{ position: 'absolute', top: 26, left: 26, right: 26, height: 150 }}><Corner v="top" h="left" /><Corner v="top" h="right" /><Corner v="bottom" h="left" /><Corner v="bottom" h="right" /></View>
      <Heading size={36} color="#FFFFFF">{t('Scan')}</Heading><Txt color="#FFFFFF" style={{ marginTop: 4 }}>{t('One page, a document or a whole pile')}</Txt></Pressable>
    <View style={{ flexDirection: 'row', gap: 12, marginTop: 12 }}><Button small variant="outline" icon="photo" title={t('Photos')} onPress={add.photos} style={{ flex: 1 }} /><Button small variant="outline" icon="files" title="PDF" onPress={add.pdf} style={{ flex: 1 }} /></View>
    {b && <Card title={t('{n} page to send|{n} pages to send', { n: b.pages.length })} subtitle={t('Scanned, not sent yet')} onPress={() => r.push('/batch')} />}
    {waiting.length > 0 && <Card title={waiting[0]!.error ? t('{n} page waiting to be sent|{n} pages waiting to be sent', { n }) : t('Sending {n} page|Sending {n} pages', { n })} subtitle={waiting[0]!.error ? toText(waiting[0]!.error) : t('You can close the app')} onPress={() => r.push(`/upload/${waiting[0]!.id}`)} />}
    {refused.map((l) => <Card key={l.id} title={t('An upload was refused')} subtitle={toText(l.error)} onPress={() => r.push(`/upload/${l.id}`)} />)}
    {doubtful && <Card highlighted title={t('One document to review|{n} documents to review', { n: doubts.data!.total })} subtitle={doubtful.title} onPress={() => r.push(`/document/${doubtful.id}?check=1`)} />}
    <Pressable accessibilityRole="search" accessibilityLabel={t('What are you looking for?')} onPress={() => r.push('/search')} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 52, marginTop: 16, paddingHorizontal: 14, borderWidth: 1, borderColor: C.line, borderRadius: 14, backgroundColor: C.surface }}><Icon name="search" color={C.grey} /><Txt muted>{t('What are you looking for?')}</Txt></Pressable>
    <Heading size={19} style={{ marginTop: 26, marginBottom: 10 }}>{t('Latest documents')}</Heading>
    {recent.data?.offline && <Info>{recent.data.documents.length ? t('Offline. Here are the documents kept on this phone.') : t('Offline. Your documents will appear when the server answers.')}</Info>}
    {recent.error && <Info tone="error">{messageOf(recent.error)}</Info>}
    {recent.data?.documents.map((d) => <DocumentRow key={d.id} d={d} />)}
    {recent.data && !recent.data.offline && !recent.data.documents.length && <Txt muted>{t('No documents yet. Scan your first paper.')}</Txt>}
  </Screen>;
}
const Card = ({ title, subtitle, onPress, highlighted }: { title: string; subtitle: string; onPress: () => void; highlighted?: boolean }) => <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => ({ marginTop: 12, padding: 16, borderRadius: 14, backgroundColor: highlighted ? C.highlighted : C.surface, opacity: pressed ? 0.7 : 1 })}><Txt bold>{title}</Txt><Txt size={14} {...(highlighted ? {} : { muted: true })}>{subtitle}</Txt></Pressable>;
