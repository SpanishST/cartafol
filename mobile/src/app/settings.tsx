import Constants from 'expo-constants';
import { Alert } from 'react-native';
import { t } from '../logic/i18n.ts';
import { useLangue } from '../native/language.ts';
import { demander, adresse, toutOublier } from '../native/api.ts';
import { useLots } from '../native/uploads.ts';
import { liaison, useLiaison } from '../native/link.ts';
import { Bouton, ChoixLangue, Ecran, Info, Texte, Titre } from '../ui.tsx';

export default function Reglages() {
  useLangue();
  const l = useLiaison(), lots = useLots(), n = lots.filter((x) => x.etat === 'attente' || x.etat === 'brouillon').reduce((s, x) => s + x.pages.length, 0);
  // Le serveur est prévenu s'il répond ; sinon le téléphone oublie quand même son jeton.
  const delier = () => Alert.alert(t('Délier ce téléphone ?'), n ? t('{n} page pas encore sur le serveur restera sur ce téléphone jusqu’à la prochaine liaison.|{n} pages pas encore sur le serveur resteront sur ce téléphone jusqu’à la prochaine liaison.', { n }) : t('Vos documents restent sur le serveur.'), [{ text: t('Annuler'), style: 'cancel' }, { text: t('Délier'), style: 'destructive', onPress: () => void demander('DELETE', adresse('/api/appareils/moi'), undefined, 5000).catch(() => {}).then(() => { toutOublier(); liaison.poser(null); }) }]);
  return <Ecran><Titre>{t('Réglages')}</Titre>
    <Texte gras style={{ marginTop: 24 }}>{t('Serveur')}</Texte><Texte style={{ marginTop: 4 }}>{l?.serveur}</Texte>
    {l?.serveur.startsWith('http://') && <Info>{t('Cette adresse n’est pas chiffrée. Utilisez-la seulement sur votre réseau, à la maison.')}</Info>}
    <Texte discret style={{ marginTop: 12 }}>{t('Le modèle, Telegram et les domaines se règlent dans l’interface web.')}</Texte>
    <Texte gras style={{ marginTop: 24, marginBottom: 8 }}>{t('Langue')}</Texte><ChoixLangue />
    <Bouton genre="contour" titre={t('Délier ce téléphone')} onPress={delier} style={{ marginTop: 24 }} />
    <Texte taille={14} discret style={{ marginTop: 24 }}>Cartafol {Constants.expoConfig?.version}</Texte></Ecran>;
}
