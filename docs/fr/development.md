[Documentation](README.md) · [English](../en/development.md)

# Développement

## Organisation

| Dossier | Contenu |
| --- | --- |
| `core` | Lecture, classement et recherche, et ce que partagent le serveur, le web et l'app |
| `server` | API, base, file de tâches, bot Telegram, serveur MCP, ligne de commande |
| `web` | Interface web |
| `mobile` | App Android (Expo), installée à part |
| `bench` | Banc d'essai des modèles |

Le code, ses commentaires et ses messages sont en anglais. Les autres langues se trouvent seulement dans `core/src/shared/locales`.

## Tests

`npm test`, `npm run types`, et `npm run test:web` pour les parcours dans un vrai navigateur, dans toutes les langues (Edge, ou `TEST_BROWSER=chrome`). Tous utilisent un faux modèle, sans clé ni document réel.

Pour l'app : `npm run types` dans `mobile`, puis, avec un émulateur Android démarré, `node build.mjs --emulator` et `node test/emulator.ts cartafol-<version>-emulator.apk`.

## Images du README

`node web/test/showcase.ts` les refait à partir de la vraie interface web et de la vraie app, avec des papiers inventés. L'émulateur Android doit être démarré, avec l'app installée : les données de l'app sont effacées. `node web/test/showcase-telegram.ts` fait de même pour les discussions Telegram, sans l'émulateur : les messages sont ceux du vrai bot.

## Versions

Le serveur, l'interface web et l'app Android partagent un seul numéro, comme `1.5.0` : le dernier chiffre change pour des corrections, celui du milieu pour des nouveautés, le premier quand une mise à jour vous demande quelque chose. Il s'affiche en bas du menu, dans les réglages de l'app et dans la première ligne du journal.

`npm version minor --no-git-tag-version` (ou `patch`, `major`) le change partout, y compris le code de version dont Android a besoin. Chaque version est publiée sous l'étiquette `v1.5.0` sur GitHub et `1.5.0` sur Docker Hub, où `latest` la suit.

## Compiler l'APK

Il faut le JDK 17 et le SDK Android, avec `JAVA_HOME` et `ANDROID_HOME` définis.

```sh
cd mobile
npm install
node build.mjs
```

Sous Windows, si `ninja` signale un chemin de plus de 260 caractères, remplacer `ninja.exe` dans `cmake/3.22.1/bin` du SDK par la version 1.12 ou plus.

La première compilation crée la clé de signature dans `mobile/signing-key`. **Sauvegardez ce dossier** : sans cette clé, Android refuse les mises à jour, et il faut désinstaller l'app, ce qui efface les pages pas encore envoyées.

Pour publier une nouvelle version, augmenter `version` et `android.versionCode` dans `mobile/app.json`.

## Ajouter une langue

Chaque langue tient dans un seul fichier de `core/src/shared/locales` : textes, pluriels, formats des nombres et des dates, domaines de départ, et ce qu'il faut à l'IA pour l'écrire. Pour le portugais :

1. Copier `es.ts` en `pt.ts` et le traduire. Les clés sont les textes anglais : ne pas y toucher.
2. Ajouter `pt` à `LANGUAGES` dans `core/src/shared/i18n.ts`, et à `core/src/shared/translations.ts`.
3. Lancer `npm run types` et `npm test` : ils contrôlent les trous, les balises, les pluriels et les domaines.

La langue apparaît alors dans l'interface web, l'app, Telegram et les consignes de l'IA. Une traduction partielle marche : ce qui manque s'affiche en anglais. `npm run languages` montre l'avancement de chaque langue, et `npm run languages -- pt` ce qui manque. Les régions comme `pt-BR` sont acceptées. Les langues écrites de droite à gauche ne le sont pas encore : il faudrait d'abord adapter les écrans.

Cette documentation a un dossier par langue dans `docs`, avec les mêmes noms de fichiers. Pour la traduire, copier `docs/en` en `docs/pt`, puis ajouter la langue à [`docs/README.md`](../README.md).

## Banc d'essai

Facultatif : compare plusieurs modèles sur vos documents.

1. Déposer les documents dans `bench/data/documents` :
   - un PDF ou une image par document, ou un dossier par document de plusieurs pages ;
   - pour comparer avec Telegram, un sous-dossier `telegram` contenant les mêmes pages reçues par Telegram.
2. Lancer, dans l'ordre :

| Commande | Effet |
| --- | --- |
| `npm run bench -- check` | Contrôle les fichiers, sans rien envoyer |
| `npm run bench -- read` | Fait lire chaque document par chaque modèle. Relancer reprend sans repayer |
| `npm run bench -- expected` | Préremplit `bench/data/expected.json` avec les valeurs lues |
| `npm run bench -- search` | Joue les recherches de `bench/data/searches.json` |
| `npm run bench -- report` | Compare les modèles et écrit `bench/results/report.md` |

Après `expected`, comparer chaque document avec le papier, corriger, puis passer `verified` à `true`. Seuls les documents vérifiés sont notés.

`searches.json` contient une vingtaine de recherches et le document attendu, soit le nom du fichier sans extension ou celui du dossier :

```json
[{ "query": "machine à laver en panne", "document": "garantie-lave-linge" }]
```

Formats acceptés : JPEG, PNG, WebP et PDF. Le HEIC doit être converti.

Les modèles comparés sont dans `bench/models.json`, les domaines dans `bench/categories.json`.
