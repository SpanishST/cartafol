import { useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { Alert, View } from 'react-native';
import type { Details } from '../../../../core/src/shared/contract.ts';
import { capitalize } from '../../../../core/src/shared/text.ts';
import { t } from '../../logic/i18n.ts';
import { compare, fill } from '../../logic/form.ts';
import { useCorrect, useDocument, useCategories, useSpaces } from '../../document.ts';
import { call, messageOf, forgetDocument } from '../../native/api.ts';
import { SpaceChoice } from '../../space.tsx';
import { Button, Screen, Chip, TextField, Txt, Heading, useToast, useGoBack, useTheme } from '../../ui.tsx';

export default function Correct() {
  useTheme();
  const id = Number(useLocalSearchParams<{ id: string }>().id), { data } = useDocument(id);
  return data ? <Form d={data} /> : <Screen>{null}</Screen>;
}
const Form = ({ d }: { d: Details }) => {
  const r = useRouter(), goBack = useGoBack(), client = useQueryClient(), toast = useToast(), categories = useCategories(), spaces = useSpaces(), { correct } = useCorrect(d.id), [f, setF] = useState(() => fill(d)), [errors, setErrors] = useState<Record<string, string>>({}), [busy, setBusy] = useState(false);
  const save = async () => { const c = compare(d, f); setErrors(c.errors); if (Object.keys(c.errors).length) return; if (!c.change) { goBack(); return; } setBusy(true); if (await correct(c.change, t('Corrected.'))) goBack(); setBusy(false); };
  const remove = () => Alert.alert(t('Delete this document?'), t('“{title}” will be erased from the server for good.', { title: d.title }), [{ text: t('Keep'), style: 'cancel' }, { text: t('Delete'), style: 'destructive', onPress: () => void call('DELETE', `/api/documents/${d.id}`).then(() => { forgetDocument(d.id); void client.invalidateQueries({ queryKey: ['documents'] }); toast({ text: t('Document deleted.') }); r.dismissTo('/'); }).catch((e) => toast({ text: messageOf(e) })) }]);
  return <Screen footer={<Button title={t('Save')} busy={busy} onPress={() => void save()} />}>
    <Heading>{t('Correct')}</Heading>
    <View style={{ gap: 18, marginTop: 20 }}>
      <TextField label={t('Title')} value={f.title} error={errors.title} maxLength={200} onChangeText={(title) => setF({ ...f, title })} />
      <View style={{ gap: 8 }}><Txt bold size={15}>{t('Filed in')}</Txt><View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>{(categories.data?.map((x) => x.name) ?? [f.category]).map((n) => <Chip key={n} title={n} active={n === f.category} onPress={() => setF({ ...f, category: n })} />)}</View></View>
      {spaces.length > 0 && <SpaceChoice spaces={spaces} chosen={f.space} choose={(space) => setF({ ...f, space })} />}
      <TextField label={t('Sender')} value={f.sender} placeholder={t('Unknown')} onChangeText={(sender) => setF({ ...f, sender })} />
      <TextField label={t('Document date')} value={f.date} error={errors.date} placeholder={t('2026-03-18')} onChangeText={(date) => setF({ ...f, date })} />
      {d.fields.map((c) => <TextField key={c.id} label={capitalize(c.key)} value={f.fields[c.id] ?? ''} error={errors[c.id]} {...(c.quote ? { help: t('Read: “{quote}”', { quote: c.quote }) } : {})} keyboardType={c.kind === 'amount' ? 'decimal-pad' : 'default'} onChangeText={(v) => setF({ ...f, fields: { ...f.fields, [c.id]: v } })} />)}
      <Button variant="plain" title={t('Delete this document')} onPress={remove} /></View></Screen>;
};
