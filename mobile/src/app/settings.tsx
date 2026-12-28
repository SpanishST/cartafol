import Constants from 'expo-constants';
import { Alert } from 'react-native';
import { t } from '../logic/i18n.ts';
import { useLanguage } from '../native/language.ts';
import { ask, address, forgetAll } from '../native/api.ts';
import { useBatches } from '../native/uploads.ts';
import { serverLink, useServerLink } from '../native/link.ts';
import { Button, LanguageChoice, ThemeChoice, Screen, Info, Txt, Heading, useTheme } from '../ui.tsx';

export default function Settings() {
  useLanguage(); useTheme();
  const l = useServerLink(), batches = useBatches(), n = batches.filter((x) => x.status === 'waiting' || x.status === 'draft').reduce((s, x) => s + x.pages.length, 0);
  // The server is told if it answers; otherwise the phone forgets its token all the same.
  const unlink = () => Alert.alert(t('Unlink this phone?'), n ? t('{n} page not yet on the server will stay on this phone until it is linked again.|{n} pages not yet on the server will stay on this phone until it is linked again.', { n }) : t('Your documents stay on the server.'), [{ text: t('Cancel'), style: 'cancel' }, { text: t('Unlink'), style: 'destructive', onPress: () => void ask('DELETE', address('/api/devices/me'), undefined, 5000).catch(() => {}).then(() => { forgetAll(); serverLink.set(null); }) }]);
  return <Screen><Heading>{t('Settings')}</Heading>
    <Txt bold style={{ marginTop: 24 }}>{t('Server')}</Txt><Txt style={{ marginTop: 4 }}>{l?.server}</Txt>
    {l?.server.startsWith('http://') && <Info>{t('This address is not encrypted. Use it only on your home network.')}</Info>}
    <Txt muted style={{ marginTop: 12 }}>{t('The model, Telegram and the categories are set up in the web interface.')}</Txt>
    <Txt bold style={{ marginTop: 24, marginBottom: 8 }}>{t('Language')}</Txt><LanguageChoice />
    <Txt bold style={{ marginTop: 24, marginBottom: 8 }}>{t('Appearance')}</Txt><ThemeChoice />
    <Button variant="outline" title={t('Unlink this phone')} onPress={unlink} style={{ marginTop: 24 }} />
    <Txt size={14} muted style={{ marginTop: 24 }}>Cartafol {Constants.expoConfig?.version}</Txt></Screen>;
}
