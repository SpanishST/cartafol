import { CameraView, useCameraPermissions } from 'expo-camera';
import * as Device from 'expo-device';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import { Linking, View } from 'react-native';
import { lireAdresse, lireCode } from '../logic/link.ts';
import { t } from '../logic/i18n.ts';
import { useLangue } from '../native/language.ts';
import { demander, Erreur, messageDe, toutOublier } from '../native/api.ts';
import { lancer } from '../native/uploads.ts';
import { liaison, useLiaison } from '../native/link.ts';
import { Bouton, C, ChoixLangue, Ecran, Info, Logo, P, Saisie, Texte, Titre } from '../ui.tsx';

const nom = () => [Device.manufacturer, Device.modelName].filter(Boolean).join(' ').slice(0, 60) || t('Téléphone');

/** Un nouveau lien peut arriver alors que cet écran est déjà affiché : chaque code repart d'un écran neuf. */
export default function EcranRelier() { useLangue(); const p = useLocalSearchParams<{ serveur?: string; code?: string }>(); return <Relier key={p.code ?? ''} p={p} />; }

const Relier = ({ p }: { p: { serveur?: string; code?: string } }) => {
  const r = useRouter(), actuelle = useLiaison();
  // Lien ouvert depuis une autre app : montrer le serveur avant de lui confier quoi que ce soit.
  const [propose, setPropose] = useState(() => (p.serveur && p.code ? lireCode(`cartafol://link?serveur=${encodeURIComponent(p.serveur)}&code=${encodeURIComponent(p.code)}`) : null));
  const [droit, demanderDroit] = useCameraPermissions(), [saisie, setSaisie] = useState(''), [mdp, setMdp] = useState(''), [erreur, setErreur] = useState<string | null>(null), [occupe, setOccupe] = useState(false), pris = useRef(false), ignore = useRef({ code: '', jusqua: 0 });

  const relier = async (serveur: string, preuve: { code: string } | { motdepasse: string }) => {
    if (pris.current) return;
    pris.current = true; setOccupe(true); setErreur(null);
    try {
      const x = await demander('POST', `${serveur}/api/appareils`, { ...preuve, nom: nom() }, 15_000);
      if (x.code !== 201 || !x.corps?.jeton) throw new Erreur(x.code, x.corps?.erreur ?? t('Cette adresse ne répond pas comme un serveur Cartafol.'));
      if (actuelle && actuelle.serveur !== serveur) toutOublier();
      liaison.poser({ serveur, jeton: x.corps.jeton, id: x.corps.id });
      lancer();
      r.replace('/');
    } catch (e) { setErreur(e instanceof Erreur && e.code === 0 ? t('Le serveur {serveur} ne répond pas. Ce téléphone est-il sur le même réseau ?', { serveur }) : messageDe(e)); setPropose(null);
      // Le code reste souvent devant l'appareil photo : ne pas le renvoyer en boucle. Refusé, il ne servira plus.
      if ('code' in preuve) ignore.current = { code: preuve.code, jusqua: e instanceof Erreur && e.code >= 400 && e.code < 500 ? Infinity : Date.now() + 5000 };
    }
    pris.current = false; setOccupe(false);
  };
  const scanne = (lu: string) => { if (pris.current) return; const c = lireCode(lu); if (c && c.code === ignore.current.code && Date.now() < ignore.current.jusqua) return; if (c) void relier(c.serveur, { code: c.code }); else setErreur(t('Ce code ne vient pas de Cartafol. Affichez celui de la page « Téléphones ».')); };
  const parAdresse = () => { const a = lireAdresse(saisie); if (!a) { setErreur(t('Écrivez l’adresse du serveur, par exemple 192.168.1.20:8080')); return; } if (!mdp) { setErreur(t('Écrivez aussi le mot de passe de Cartafol.')); return; } void relier(a, { motdepasse: mdp }); };

  if (propose) return <Ecran retour={false} pied={<><Bouton titre={t('Relier ce téléphone')} occupe={occupe} onPress={() => void relier(propose.serveur, { code: propose.code })} /><Bouton genre="contour" titre={t('Annuler')} onPress={() => { setPropose(null); if (actuelle) r.replace('/'); }} /></>}>
    <Titre style={{ marginTop: 24 }}>{t('Relier à ce serveur ?')}</Titre><Texte gras taille={18} style={{ marginTop: 20 }}>{propose.serveur}</Texte><Texte discret style={{ marginTop: 12 }}>{t('Vos documents lui seront envoyés. Continuez seulement si c’est bien votre serveur.')}</Texte>
    {actuelle && <Info>{t('Ce téléphone est déjà relié à {serveur}. Ce serveur sera remplacé.', { serveur: actuelle.serveur })}</Info>}</Ecran>;
  return <Ecran retour={!!actuelle}>
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}><Logo taille={32} /><Titre taille={22} style={{ fontFamily: P.titreGras }}>Cartafol</Titre></View>
    <Titre style={{ marginTop: 24 }}>{t('Reliez ce téléphone à votre serveur')}</Titre>
    <Texte discret style={{ marginTop: 12 }}>{t('Sur l’ordinateur, ouvrez Cartafol, page « Téléphones », puis visez le code affiché.')}</Texte>
    <View style={{ height: 264, marginTop: 24, borderRadius: 20, overflow: 'hidden', backgroundColor: C.lecteur, alignItems: 'center', justifyContent: 'center' }}>
      {droit?.granted ? <CameraView style={{ width: '100%', height: '100%' }} barcodeScannerSettings={{ barcodeTypes: ['qr'] }} onBarcodeScanned={({ data }) => scanne(data)} />
        : droit && <View style={{ padding: 24, gap: 14 }}><Texte style={{ textAlign: 'center' }}>{droit.canAskAgain ? t('L’appareil photo sert à lire le code et à scanner vos papiers.') : t('L’appareil photo est refusé. Autorisez-le dans les réglages du téléphone.')}</Texte><Bouton titre={droit.canAskAgain ? t('Viser le code') : t('Ouvrir les réglages')} onPress={() => void (droit.canAskAgain ? demanderDroit() : Linking.openSettings())} /></View>}
    </View>
    {erreur && <Info ton="erreur">{erreur}</Info>}
    <View style={{ gap: 14, marginTop: 28 }}>
      <Titre taille={19}>{t('Ou sans le code')}</Titre>
      <Saisie label={t('Adresse du serveur')} placeholder="192.168.1.20:8080" value={saisie} onChangeText={setSaisie} autoCapitalize="none" autoCorrect={false} keyboardType="url" />
      <Saisie label={t('Mot de passe de Cartafol')} value={mdp} onChangeText={setMdp} secureTextEntry autoCapitalize="none" autoComplete="current-password" onSubmitEditing={parAdresse} />
      <Bouton titre={t('Relier')} occupe={occupe} onPress={parAdresse} />
      <Texte taille={14} discret>{t('Une adresse en http n’est pas chiffrée : gardez-la pour votre réseau, à la maison.')}</Texte>
      <View style={{ marginTop: 10 }}><ChoixLangue /></View>
    </View></Ecran>;
};
