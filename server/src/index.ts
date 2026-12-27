import { chargerEnv, lireConfig } from './config.ts';
import { enClair, enLangue, langueSysteme, t } from './i18n.ts';
import { montrerLien } from './link.ts';
import { creerServeur } from './server.ts';

try {
  chargerEnv();
  const config = enLangue(langueSysteme(), () => lireConfig());
  const s = await creerServeur(config, { journal: true, relier: (lien) => void enLangue(langueSysteme(), () => montrerLien(lien)) });
  await s.app.listen({ host: config.CARTAFOL_HOST, port: config.PORT });
  enLangue(langueSysteme(), () => {
    console.log(t('Cartafol écoute sur {adresse}', { adresse: s.app.listeningOrigin }));
    if (s.fichierJeton) console.log(t('Jeton d’accès : {fichier}', { fichier: s.fichierJeton }));
    if (!s.reglages.lire().OPENROUTER_API_KEY) console.log(t('Aucune clé de modèle : saisissez-la dans l’interface, page Moteur IA. Les envois sont gardés et seront lus dès qu’elle sera là.'));
  });
  let fini = false;
  for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => { if (!fini) { fini = true; void s.fermer().then(() => process.exit(0)); } });
} catch (e) { console.error(enLangue(langueSysteme(), () => enClair(e))); process.exit(1); }
