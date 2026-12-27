import { useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { Alert, View } from 'react-native';
import type { Fiche } from '../../../../core/src/shared/contract.ts';
import { majuscule } from '../../../../core/src/shared/text.ts';
import { t } from '../../logic/i18n.ts';
import { comparer, remplir } from '../../logic/form.ts';
import { useCorriger, useDocument, useDomaines, useEspaces } from '../../document.ts';
import { appeler, messageDe, oublierDocument } from '../../native/api.ts';
import { ChoixEspace } from '../../space.tsx';
import { Bouton, Ecran, Pastille, Saisie, Texte, Titre, useAvis, useRetour } from '../../ui.tsx';

export default function Corriger() {
  const id = Number(useLocalSearchParams<{ id: string }>().id), { data } = useDocument(id);
  return data ? <Formulaire d={data} /> : <Ecran>{null}</Ecran>;
}
const Formulaire = ({ d }: { d: Fiche }) => {
  const r = useRouter(), revenir = useRetour(), client = useQueryClient(), avis = useAvis(), domaines = useDomaines(), espaces = useEspaces(), { corriger } = useCorriger(d.id), [f, setF] = useState(() => remplir(d)), [erreurs, setErreurs] = useState<Record<string, string>>({}), [occupe, setOccupe] = useState(false);
  const enregistrer = async () => { const c = comparer(d, f); setErreurs(c.erreurs); if (Object.keys(c.erreurs).length) return; if (!c.modification) { revenir(); return; } setOccupe(true); if (await corriger(c.modification, t('Corrigé.'))) revenir(); setOccupe(false); };
  const supprimer = () => Alert.alert(t('Supprimer ce document ?'), t('« {titre} » sera effacé du serveur pour de bon.', { titre: d.titre }), [{ text: t('Garder'), style: 'cancel' }, { text: t('Supprimer'), style: 'destructive', onPress: () => void appeler('DELETE', `/api/documents/${d.id}`).then(() => { oublierDocument(d.id); void client.invalidateQueries({ queryKey: ['documents'] }); avis({ texte: t('Document supprimé.') }); r.dismissTo('/'); }).catch((e) => avis({ texte: messageDe(e) })) }]);
  return <Ecran pied={<Bouton titre={t('Enregistrer')} occupe={occupe} onPress={() => void enregistrer()} />}>
    <Titre>{t('Corriger')}</Titre>
    <View style={{ gap: 18, marginTop: 20 }}>
      <Saisie label={t('Titre')} value={f.titre} erreur={erreurs.titre} maxLength={200} onChangeText={(titre) => setF({ ...f, titre })} />
      <View style={{ gap: 8 }}><Texte gras taille={15}>{t('Rangé dans')}</Texte><View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>{(domaines.data?.map((x) => x.nom) ?? [f.domaine]).map((n) => <Pastille key={n} titre={n} actif={n === f.domaine} onPress={() => setF({ ...f, domaine: n })} />)}</View></View>
      {espaces.length > 0 && <ChoixEspace espaces={espaces} choisi={f.espace} choisir={(espace) => setF({ ...f, espace })} />}
      <Saisie label={t('Émetteur')} value={f.emetteur} placeholder={t('Inconnu')} onChangeText={(emetteur) => setF({ ...f, emetteur })} />
      <Saisie label={t('Date du document')} value={f.date} erreur={erreurs.date} placeholder={t('18/03/2026')} onChangeText={(date) => setF({ ...f, date })} />
      {d.champs.map((c) => <Saisie key={c.id} label={majuscule(c.cle)} value={f.champs[c.id] ?? ''} erreur={erreurs[c.id]} {...(c.citation ? { aide: t('Lu : « {citation} »', { citation: c.citation }) } : {})} keyboardType={c.nature === 'montant' ? 'decimal-pad' : 'default'} onChangeText={(v) => setF({ ...f, champs: { ...f.champs, [c.id]: v } })} />)}
      <Bouton genre="nu" titre={t('Supprimer ce document')} onPress={supprimer} /></View></Ecran>;
};
