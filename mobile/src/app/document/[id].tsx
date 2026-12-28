import { useQuery } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { useLocalSearchParams, useRouter } from 'expo-router';
import * as Sharing from 'expo-sharing';
import { useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';
import type { Details, Question, Summary } from '../../../../core/src/shared/contract.ts';
import { formatDay, parseAmount, capitalize, formatAmount, typeset } from '../../../../core/src/shared/text.ts';
import { t } from '../../logic/i18n.ts';
import { parseDate } from '../../logic/form.ts';
import { useCorrect, useDocument } from '../../document.ts';
import { call, ApiError, image, messageOf, downloadPdf } from '../../native/api.ts';
import { Button, C, Screen, Info, TextField, Txt, Heading, useToast, useTheme } from '../../ui.tsx';

export default function DocumentScreen() {
  useTheme();
  const p = useLocalSearchParams<{ id: string; check?: string }>(), id = Number(p.id), r = useRouter(), toast = useToast(), { data: d, error } = useDocument(id), [busy, setBusy] = useState(false), { correct, apply } = useCorrect(id);
  const rest = useQuery({ queryKey: ['documents', 'to_review'], queryFn: () => call<{ documents: Summary[] }>('GET', '/api/documents?status=to_review&limit=200'), enabled: !!p.check });
  // The pages of an open document stay readable offline.
  useEffect(() => { if (d && !d.offline) for (const x of d.content.slice(0, 12)) { const s = image(x.id); void Image.prefetch([s.uri], { cachePolicy: 'disk', headers: s.headers }); } }, [d]);
  if (error) return <Screen><Heading>{error instanceof ApiError && error.code === 404 ? t('This document no longer exists') : t('Document unavailable')}</Heading><Info tone="error">{messageOf(error)}</Info></Screen>;
  if (!d) return <Screen>{null}</Screen>;
  if (d.status === 'reading') return <Screen><Heading>{t('Filing in progress…')}</Heading><Txt muted style={{ marginTop: 10 }}>{t('This page updates by itself.')}</Txt></Screen>;
  const share = async () => { setBusy(true); try { await Sharing.shareAsync(await downloadPdf(d), { mimeType: 'application/pdf', UTI: 'com.adobe.pdf', dialogTitle: d.title }); } catch (e) { toast({ text: messageOf(e) }); } setBusy(false); };
  const place = [d.category, d.space].filter(Boolean).join(', ');
  const next = rest.data?.documents.find((x) => x.id !== id), others = rest.data?.documents.filter((x) => x.id !== id).length ?? 0;
  return <Screen right={<Txt size={15} muted>{p.check && d.status === 'to_review' && others ? t('{n} left to review', { n: others + 1 }) : t('{n} page|{n} pages', { n: d.pages })}</Txt>}
    footer={<View style={{ flexDirection: 'row', gap: 12 }}><Button variant="outline" title={t('Correct')} inactive={!!d.offline} onPress={() => r.push(`/edit/${id}`)} style={{ flex: 1 }} /><Button icon="share" title={t('Share')} busy={busy} inactive={!!d.offline} onPress={() => void share()} style={{ flex: 1 }} /></View>}>
    <Pressable accessibilityRole="button" accessibilityLabel={t('Read the document')} onPress={() => r.push(`/read/${id}`)} style={{ height: 230, marginHorizontal: -24, paddingTop: 20, alignItems: 'center', backgroundColor: C.reader, overflow: 'hidden' }}>
      <Image source={image(d.first_page)} style={{ width: 256, height: 360, backgroundColor: C.surface }} contentFit="cover" contentPosition="top" cachePolicy="disk" />
      <View style={{ position: 'absolute', right: 16, bottom: 14, minHeight: 44, justifyContent: 'center', paddingHorizontal: 20, borderRadius: 22, backgroundColor: C.ink }}><Txt bold size={15} color={C.onInk}>{t('Read')}</Txt></View></Pressable>
    {d.offline && <Info>{t('Offline. Here is the copy kept on this phone.')}</Info>}
    <Heading size={26} style={{ marginTop: 18 }}>{typeset(d.title)}</Heading>
    <Txt muted style={{ marginTop: 6 }}>{d.sender ? t('{sender}, filed in {category}', { sender: d.sender, category: place }) : t('Filed in {category}', { category: place })}</Txt>
    {!!d.description && <Txt style={{ marginTop: 12 }}>{typeset(d.description)}</Txt>}
    {d.question && !d.offline ? <Doubt key={`${d.question.kind}${d.question.field}`} q={d.question} id={id} correct={correct} apply={apply} /> : p.check && d.status === 'filed' && <View style={{ marginTop: 18, padding: 18, gap: 12, borderRadius: 16, backgroundColor: C.goodBackground }}><Txt bold>{t('Document reviewed')}</Txt>{next ? <Button small title={t('Next document')} onPress={() => r.replace(`/document/${next.id}?check=1`)} /> : <Txt>{t('That was the last one.')}</Txt>}</View>}
    <View style={{ marginTop: 18, borderBottomWidth: 1, borderColor: C.line }}>
      <Row k={t('Document date')} v={d.date ? formatDay(d.date) : t('No date')} />
      {d.fields.map((c) => <Row key={c.id} k={capitalize(c.key)} doubt={!!c.problem} v={c.kind === 'amount' && Number.isFinite(Number(c.value)) ? formatAmount(c.value, c.quote) : c.kind === 'date' && parseDate(c.value) ? formatDay(c.value) : c.value}
        {...(c.quote && c.page && c.problem !== 'quote not found' ? { view: () => r.push({ pathname: '/read/[id]', params: { id: p.id, page: String(c.page), quote: c.quote! } }) } : {})} />)}</View>
    {d.fields.some((c) => c.quote) && <Txt size={14} muted style={{ marginTop: 10 }}>{t('Tap a value to see where it comes from.')}</Txt>}
  </Screen>;
}
const Row = ({ k, v, view, doubt }: { k: string; v: string; view?: () => void; doubt?: boolean }) => <Pressable {...(view ? { accessibilityRole: 'button' as const, accessibilityHint: t('Shows the passage in the document') } : {})} disabled={!view} onPress={view} style={({ pressed }) => ({ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: 16, minHeight: 48, paddingVertical: 12, borderTopWidth: 1, borderColor: C.line, opacity: pressed ? 0.6 : 1 })}><Txt muted style={{ flexShrink: 1 }}>{k}</Txt><Txt bold style={[{ textAlign: 'right', flexShrink: 1 }, doubt && { backgroundColor: C.highlighted, paddingHorizontal: 4 }]}>{v}</Txt></Pressable>;

const Doubt = ({ q, id, correct, apply }: { q: Question; id: number } & Pick<ReturnType<typeof useCorrect>, 'correct' | 'apply'>) => {
  const toast = useToast(), [free, setFree] = useState(false), [typed, setTyped] = useState(''), [error, setError] = useState<string | null>(null), [busy, setBusy] = useState(false);
  const run = async (f: () => Promise<unknown>) => { if (busy) return; setBusy(true); await f(); setBusy(false); };
  const reply = (v: string) => run(() => correct(q.kind === 'date' ? { date: v || null } : q.kind === 'sender' ? { sender: v } : { fields: [{ id: q.field!, value: v }] }, t('Got it.')));
  const isAmount = q.kind === 'field' && q.choices.length > 1, type = q.kind === 'date' ? t('Other date') : q.kind === 'sender' ? t('Write the name') : t('Other answer');
  const validate = () => { const v = q.kind === 'date' ? parseDate(typed) : isAmount ? parseAmount(typed) : typed.trim(); if (!v) setError(q.kind === 'date' ? t('Write the date like 2026-03-18.') : isAmount ? t('Write an amount, for example 84.20.') : t('Write an answer.')); else void reply(v); };
  const choiceButton = (title: string, onPress: () => void) => <Button key={title} small variant="white" title={typeset(title)} inactive={busy} onPress={onPress} style={{ borderColor: C.ink }} />, link = (title: string, onPress: () => void) => <Button key={title} small variant="plain" title={title} inactive={busy} onPress={onPress} />;
  return <View style={{ marginTop: 20, padding: 20, borderRadius: 16, backgroundColor: C.highlighted }}><Heading size={20}>{typeset(q.question)}</Heading>{!!q.detail && <Txt style={{ marginTop: 6 }}>{typeset(q.detail)}</Txt>}
    {free ? <View style={{ marginTop: 14, gap: 12 }}><TextField label={type} autoFocus value={typed} onChangeText={setTyped} error={error} onSubmitEditing={validate} keyboardType={isAmount ? 'decimal-pad' : 'default'} {...(q.kind === 'date' ? { placeholder: t('2026-03-18') } : {})} /><View style={{ flexDirection: 'row', gap: 10 }}><Button small variant="ink" title={t('Confirm')} busy={busy} onPress={validate} style={{ flex: 1 }} />{link(t('Cancel'), () => setFree(false))}</View></View>
      : <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 14 }}>
        {q.choices.map((c) => choiceButton(c.label, () => void reply(c.value)))}
        {q.kind === 'classification' && choiceButton(t('Try again'), () => void run(() => call<Details>('POST', `/api/documents/${id}/reclassify`).then(apply).catch((e) => toast({ text: messageOf(e) }))))}
        {(q.kind === 'classification' || q.kind === 'free') && choiceButton(q.kind === 'free' ? t('It’s fine') : t('Leave as is'), () => void run(() => correct({ verified: true }, t('Got it.'))))}
        {['date', 'sender', 'field'].includes(q.kind) && link(type, () => setFree(true))}
        {q.kind === 'date' && link(t('File without a date'), () => void reply(''))}
        {q.kind === 'sender' && link(t('I don’t know'), () => void reply(''))}</View>}</View>;
};
