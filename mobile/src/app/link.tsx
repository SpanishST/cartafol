import { CameraView, useCameraPermissions } from 'expo-camera';
import * as Device from 'expo-device';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import { Linking, View } from 'react-native';
import { parseAddress, parseCode } from '../logic/link.ts';
import { t } from '../logic/i18n.ts';
import { useLanguage } from '../native/language.ts';
import { ask, ApiError, messageOf, forgetAll } from '../native/api.ts';
import { launch } from '../native/uploads.ts';
import { serverLink, useServerLink } from '../native/link.ts';
import { Button, C, LanguageChoice, Screen, Info, Logo, FONTS, TextField, Txt, Heading, useTheme } from '../ui.tsx';

const name = () => [Device.manufacturer, Device.modelName].filter(Boolean).join(' ').slice(0, 60) || t('Phone');

/** A new link can arrive while this screen is already shown: each code starts from a fresh screen. */
export default function LinkScreen() { useLanguage(); useTheme(); const p = useLocalSearchParams<{ server?: string; code?: string }>(); return <Pair key={p.code ?? ''} p={p} />; }

const Pair = ({ p }: { p: { server?: string; code?: string } }) => {
  const r = useRouter(), current = useServerLink();
  // Link opened from another app: show the server before trusting it with anything.
  const [suggested, setSuggested] = useState(() => (p.server && p.code ? parseCode(`cartafol://link?server=${encodeURIComponent(p.server)}&code=${encodeURIComponent(p.code)}`) : null));
  const [permission, askPermission] = useCameraPermissions(), [input, setInput] = useState(''), [password, setPassword] = useState(''), [error, setError] = useState<string | null>(null), [busy, setBusy] = useState(false), taken = useRef(false), ignore = useRef({ code: '', until: 0 });

  const pair = async (server: string, credentials: { code: string } | { password: string }) => {
    if (taken.current) return;
    taken.current = true; setBusy(true); setError(null);
    try {
      const x = await ask('POST', `${server}/api/devices`, { ...credentials, name: name() }, 15_000);
      if (x.code !== 201 || !x.body?.token) throw new ApiError(x.code, x.body?.error ?? t('This address does not answer like a Cartafol server.'));
      if (current && current.server !== server) forgetAll();
      serverLink.set({ server, token: x.body.token, id: x.body.id });
      launch();
      r.replace('/');
    } catch (e) { setError(e instanceof ApiError && e.code === 0 ? t('The server {server} is not answering. Is this phone on the same network?', { server }) : messageOf(e)); setSuggested(null);
      // The code often stays in front of the camera: do not send it over and over. Once refused, it will not work again.
      if ('code' in credentials) ignore.current = { code: credentials.code, until: e instanceof ApiError && e.code >= 400 && e.code < 500 ? Infinity : Date.now() + 5000 };
    }
    taken.current = false; setBusy(false);
  };
  const scanned = (text: string) => { if (taken.current) return; const c = parseCode(text); if (c && c.code === ignore.current.code && Date.now() < ignore.current.until) return; if (c) void pair(c.server, { code: c.code }); else setError(t('This code is not from Cartafol. Show the one on the “Phones” page.')); };
  const byAddress = () => { const a = parseAddress(input); if (!a) { setError(t('Write the server address, for example 192.168.1.20:8080')); return; } if (!password) { setError(t('Also write the Cartafol password.')); return; } void pair(a, { password: password }); };

  if (suggested) return <Screen back={false} footer={<><Button title={t('Link this phone')} busy={busy} onPress={() => void pair(suggested.server, { code: suggested.code })} /><Button variant="outline" title={t('Cancel')} onPress={() => { setSuggested(null); if (current) r.replace('/'); }} /></>}>
    <Heading style={{ marginTop: 24 }}>{t('Link to this server?')}</Heading><Txt bold size={18} style={{ marginTop: 20 }}>{suggested.server}</Txt><Txt muted style={{ marginTop: 12 }}>{t('Your documents will be sent to it. Continue only if this really is your server.')}</Txt>
    {current && <Info>{t('This phone is already linked to {server}. That server will be replaced.', { server: current.server })}</Info>}</Screen>;
  return <Screen back={!!current}>
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}><Logo size={32} /><Heading size={22} style={{ fontFamily: FONTS.titleBold }}>Cartafol</Heading></View>
    <Heading style={{ marginTop: 24 }}>{t('Link this phone to your server')}</Heading>
    <Txt muted style={{ marginTop: 12 }}>{t('On your computer, open Cartafol, go to the “Phones” page, then point at the code shown.')}</Txt>
    <View style={{ height: 264, marginTop: 24, borderRadius: 20, overflow: 'hidden', backgroundColor: C.reader, alignItems: 'center', justifyContent: 'center' }}>
      {permission?.granted ? <CameraView style={{ width: '100%', height: '100%' }} barcodeScannerSettings={{ barcodeTypes: ['qr'] }} onBarcodeScanned={({ data }) => scanned(data)} />
        : permission && <View style={{ padding: 24, gap: 14 }}><Txt style={{ textAlign: 'center' }}>{permission.canAskAgain ? t('The camera is used to read the code and scan your papers.') : t('The camera is not allowed. Allow it in the phone settings.')}</Txt><Button title={permission.canAskAgain ? t('Scan the code') : t('Open settings')} onPress={() => void (permission.canAskAgain ? askPermission() : Linking.openSettings())} /></View>}
    </View>
    {error && <Info tone="error">{error}</Info>}
    <View style={{ gap: 14, marginTop: 28 }}>
      <Heading size={19}>{t('Or without the code')}</Heading>
      <TextField label={t('Server address')} placeholder="192.168.1.20:8080" value={input} onChangeText={setInput} autoCapitalize="none" autoCorrect={false} keyboardType="url" />
      <TextField label={t('Cartafol password')} value={password} onChangeText={setPassword} secureTextEntry autoCapitalize="none" autoComplete="current-password" onSubmitEditing={byAddress} />
      <Button title={t('Link')} busy={busy} onPress={byAddress} />
      <Txt size={14} muted>{t('An http address is not encrypted: keep it for your home network.')}</Txt>
      <View style={{ marginTop: 10 }}><LanguageChoice /></View>
    </View></Screen>;
};
