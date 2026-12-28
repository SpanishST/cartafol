import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect } from 'react';
import { Alert, Pressable, View } from 'react-native';
import type { Upload } from '../../../../core/src/shared/contract.ts';
import { describeReason } from '../../../../core/src/shared/text.ts';
import { toText, t } from '../../logic/i18n.ts';
import { call, messageOf } from '../../native/api.ts';
import { queue, launch, useBatches } from '../../native/uploads.ts';
import { Progress, Button, C, Screen, Icon, Info, Txt, Heading, useToast, useTheme, Thumbnail } from '../../ui.tsx';
import { useAdd } from '../index.tsx';

export default function UploadTracking() {
  useTheme();
  const { id } = useLocalSearchParams<{ id: string }>(), r = useRouter(), add = useAdd(), toast = useToast(), client = useQueryClient(), l = useBatches().find((x) => x.id === id);
  // Once received, the server tells the rest of the story.
  const q = useQuery({ queryKey: ['upload', id], queryFn: () => call<Upload>('GET', `/api/uploads/${id}`), enabled: !l || (l.status === 'received' && l.tracked), refetchInterval: (x) => (x.state.data?.status === 'done' || x.state.data?.status === 'failed' ? false : 1500) }), e = q.data;
  useEffect(() => { if (e?.status === 'done') void client.invalidateQueries({ queryKey: ['documents'] }); }, [e?.status, client]);
  const footer = <><Button title={t('Scan something else')} onPress={add.scanner} /><Button variant="outline" title={t('See my documents')} onPress={() => r.dismissTo('/')} /></>;

  if (l?.status === 'refused') return <Screen footer={<><Button title={t('Try again')} onPress={() => { void queue.keep({ ...l, status: 'waiting', error: null }).then(launch); }} /><Button variant="outline" title={t('Delete these pages')} onPress={() => Alert.alert(t('Delete these pages?'), t('They are not on the server.'), [{ text: t('Keep'), style: 'cancel' }, { text: t('Delete'), style: 'destructive', onPress: () => { void queue.remove(l.id); r.dismissTo('/'); } }])} /></>}><Heading>{t('The server refused this upload')}</Heading><Info tone="error">{toText(l.error)}</Info></Screen>;
  if (l && l.status !== 'received') { const done = l.pages.filter((p) => p.sent).length; return <Screen footer={footer}><Heading>{t('Sending {n} page|Sending {n} pages', { n: l.pages.length })}</Heading><Txt muted style={{ marginTop: 10 }}>{t('You can close the app, sending will resume by itself.')}</Txt><Progress value={done / l.pages.length} label={t('Sending')} /><Txt size={15} muted style={{ marginTop: 8 }}>{t('{page} of {total}', { page: done, total: l.pages.length })}</Txt>{l.error && <Info>{toText(l.error)}</Info>}</Screen>; }
  if (l && !l.tracked) return <Screen footer={footer}><Heading>{t('Already saved')}</Heading><Txt style={{ marginTop: 12 }}>{t('The server already had this file, nothing was added.|The server already had these files, nothing was added.', { n: l.duplicates.length })}</Txt></Screen>;

  const n = e?.documents.length ?? 0, rest = e && e.status !== 'done';
  return <Screen footer={footer}>
    <Heading>{e?.status === 'failed' ? t('Reading failed') : n ? t('{found} in your page|{found} in your {n} pages', { found: t('{n} document found|{n} documents found', { n }), n: e!.pages }) : t('Received')}</Heading>
    {q.error && <Info tone="error">{messageOf(q.error)}</Info>}
    {e?.status === 'failed' && <><Info tone="error">{e.error ?? ''}</Info><Txt muted>{t('The pages are kept on the server.')}</Txt><Button variant="outline" title={t('Read again')} style={{ marginTop: 16 }} onPress={() => void call<Upload>('POST', `/api/uploads/${id}/retry`).then((x) => client.setQueryData(['upload', id], x)).catch((x) => toast({ text: messageOf(x) }))} /></>}
    {rest && e.status !== 'failed' && <Txt muted style={{ marginTop: 10 }}>{t('You can close the app, the server will finish by itself.')}</Txt>}
    {e?.waiting_reason && <Info>{t('Reading is on hold and will resume by itself: {reason}', { reason: e.waiting_reason })}</Info>}
    {e && !n && e.status === 'reading' && <><Progress value={e.pages ? e.pages_read / e.pages : 0.05} label={t('Reading')} /><Txt size={15} muted style={{ marginTop: 8 }}>{e.pages ? t('Reading, {n} page out of {total}|Reading, {n} pages out of {total}', { n: e.pages_read, total: e.pages }) : t('Preparing the pages')}</Txt></>}
    <View style={{ gap: 12, marginTop: 24 }}>{e?.documents.map((d) => { const ready = d.status !== 'reading'; return <Pressable key={d.id} accessibilityRole="button" disabled={!ready} onPress={() => r.push(`/document/${d.id}`)} style={{ flexDirection: 'row', gap: 16, padding: 18, borderRadius: 18, backgroundColor: C.surface }}><Thumbnail page={d.first_page} w={66} h={90} />
      <View style={{ flex: 1, gap: 3 }}><Txt bold size={17}>{ready ? d.title : t('{n} page|{n} pages', { n: d.pages })}</Txt><Txt size={15} muted>{ready ? [d.sender, t('{n} page|{n} pages', { n: d.pages })].filter(Boolean).join(', ') : t('Text read, filing in progress')}</Txt>
        {!ready ? <Progress value={0.7} label={t('Filing')} /> : <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 6 }}>{d.status === 'filed' ? <><Icon name="check" size={18} color={C.accent} /><Txt bold size={15} color={C.accent}>{t('Filed in {category}', { category: [d.category, d.space].filter(Boolean).join(', ') })}</Txt></> : <Txt bold size={15} style={{ backgroundColor: C.highlighted, paddingHorizontal: 6 }}>{d.reasons[0] ? describeReason(d.reasons[0]) : t('To review')}</Txt>}</View>}</View></Pressable>; })}</View>
  </Screen>;
}
