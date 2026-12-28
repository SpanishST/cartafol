<img src="web/public/icon.svg" width="96" alt="">

# Cartafol

**Shoot and forget : une photo, et c'est rangé.** [Read in English](README.md)

Cartafol garde vos papiers personnels sur votre propre serveur. Un modèle d'IA lit chaque page, donne un titre au document, relève l'émetteur, les dates et les montants, le classe et le rend facile à retrouver. Il n'y a rien à nommer, à étiqueter ni à remplir.

- **Photographier :** une page ou toute une pile, avec l'app Android ou dans une discussion Telegram. L'IA trouve où commence et où finit chaque document. On peut aussi déposer des fichiers dans le navigateur.
- **Oublier :** sans réseau, l'app garde les pages et les envoie plus tard. Cartafol ne pose une question qu'en cas de doute, par exemple pour une date difficile à lire.
- **Retrouver :** la recherche se fait avec vos mots. « Machine à laver en panne » peut faire ressortir la garantie, même si le mot « panne » n'y figure pas.
- **Demander :** Claude, Codex ou un autre [agent IA](#agents-ia-mcp) peut chercher, lire, ranger et ajouter des documents à votre place.

« Cartafol » veut dire « dossier » en galicien. Tout existe en français, anglais, espagnol, galicien, italien et allemand.

<a href="https://buymeacoffee.com/spanishst"><img src="https://cdn.buymeacoffee.com/buttons/v2/default-yellow.png" height="45" alt="Offrez-moi un café"></a>

## Installation

### Avec Docker (recommandé)

Une seule commande, rien à préparer :

```sh
docker run -d --name cartafol -p 8080:8080 -v cartafol_data:/data --restart unless-stopped spanishst/cartafol:beta
```

Ouvrir ensuite http://adresse-du-serveur:8080 et suivre les [premiers pas](#premiers-pas). L'image est sur Docker Hub : [`spanishst/cartafol`](https://hub.docker.com/r/spanishst/cartafol). Elle tourne sur les machines Intel et AMD 64 bits, pas encore sur ARM.

Ou avec Docker Compose : mettre ceci dans un fichier `compose.yaml`, puis lancer `docker compose up -d`.

```yaml
services:
  cartafol:
    image: spanishst/cartafol:beta
    restart: unless-stopped
    ports: ["8080:8080"]
    volumes: ["data:/data"]
volumes:
  data:
```

Vos documents et vos réglages sont dans le volume, pas dans le conteneur : une mise à jour les garde. Pour mettre les documents sur un NAS, mettre à jour ou sauvegarder, voir [Docker en détail](#docker-en-détail).

### Sans Docker

Il faut Node.js 24 ou plus et une copie de ce dépôt. Lancer `npm install`, puis `npm start`.

Mot de passe oublié : `npm run cli forget`, serveur lancé, puis recharger la page.

### Premiers pas

1. Ouvrir http://adresse-du-serveur:8080 (ou http://localhost:8080 sur la même machine) et choisir un mot de passe. **Le premier qui ouvre la page le choisit** : faites-le tout de suite. Choisir ensuite la langue de rangement : domaines, espace de départ, titres.
2. Menu « Réglages », page « Moteur IA » : coller une clé [OpenRouter](https://openrouter.ai/settings/keys), puis « Enregistrer et tester ».
3. Déposer une photo ou un PDF n'importe où sur la page.

## Quelle différence avec Paperless-ngx ?

[Paperless-ngx](https://github.com/paperless-ngx/paperless-ngx) est une archive complète, que l'on façonne à son goût : étiquettes, correspondants, types de documents, champs personnalisés, règles automatiques. Cartafol fait le choix inverse : le moins de décisions possible.

| | Paperless-ngx | Cartafol |
| --- | --- | --- |
| Idéal pour | Construire et affiner une archive | Se débarrasser de la pile de papiers |
| Classement | Vos étiquettes, vos types, vos règles | Quelques domaines, choisis par l'IA |
| Lecture | OCR sur votre serveur | Un modèle de vision, en ligne ou sur votre machine |
| Votre part | Régler, puis vérifier et affiner | Prendre la photo, lever les rares doutes |

Cette simplicité a un prix : par défaut, vos pages sont envoyées à un modèle en ligne, chacune coûte un peu, et il y a bien moins de réglages. Un [modèle local](#confidentialité) évite les deux premiers points, si votre machine peut le faire tourner. Si vous aimez organiser à votre façon, choisissez Paperless-ngx.

## Utiliser Cartafol

Les images ajoutées ensemble sont lues dans l'ordre de leurs noms, et l'IA sépare les documents. Chaque PDF est lu à part.

Quand une photo montre une feuille posée sur une table, l'IA donne aussi ses quatre coins, et le serveur la découpe et la redresse. Si le résultat est raté, un bouton sur la page du document remet la photo entière. Le fichier d'origine est toujours gardé.

Les réglages peuvent aussi venir d'un fichier `.env`, voir `.env.example`. Ce qui est enregistré dans l'interface l'emporte. Les clés y sont chiffrées avec `data/secret-key` : sauvegardez tout le dossier `data`.

En ligne de commande :

| Commande | Effet |
| --- | --- |
| `npm run cli send photo1.jpg photo2.jpg` | Envoie les fichiers ensemble |
| `npm run cli search machine à laver` | Cherche par mots et par sens |
| `npm run cli -- send contrat.pdf --space=Pro` | Envoie dans un espace. Marche aussi avec `search` |
| `npm run cli show 3` | Affiche le document 3 : contenu et champs lus |

Sans clé, les envois sont gardés et lus dès que la clé est renseignée.

## Langues

- **Interface :** chaque navigateur, téléphone et compte Telegram a sa langue. C'est celle de l'appareil, jusqu'à ce qu'on en choisisse une autre : page « Compte » sur le web, « Réglages » dans l'app, `/langue` dans Telegram.
- **Fiches :** l'IA écrit les titres et les descriptions dans une seule langue, commune à tous. Cartafol la demande juste après le premier mot de passe. Elle se change ensuite page « Moteur IA », ou avec `CARTAFOL_LANGUAGE` dans `.env`, et la question n'est alors pas posée. Les domaines et l'espace de départ suivent, sauf ceux qui ont été modifiés.

### Ajouter une langue

Chaque langue tient dans un seul fichier de `core/src/shared/locales` : textes, pluriels, formats des nombres et des dates, domaines de départ, et ce qu'il faut à l'IA pour l'écrire. Pour le portugais :

1. Copier `es.ts` en `pt.ts` et le traduire. Les clés sont les textes anglais : ne pas y toucher.
2. Ajouter `pt` à `LANGUAGES` dans `core/src/shared/i18n.ts`, et à `core/src/shared/translations.ts`.
3. Lancer `npm run types` et `npm test` : ils contrôlent les trous, les balises, les pluriels et les domaines.

La langue apparaît alors dans l'interface web, l'app, Telegram et les consignes de l'IA. Une traduction partielle marche : ce qui manque s'affiche en anglais. `npm run languages` montre l'avancement de chaque langue, et `npm run languages -- pt` ce qui manque. Les régions comme `pt-BR` sont acceptées. Les langues écrites de droite à gauche ne le sont pas encore : il faudrait d'abord adapter les écrans.

## Mode sombre

Le web et l'app suivent l'appareil. Pour choisir soi-même clair ou sombre : page « Compte » sur le web, « Réglages » dans l'app. Le choix ne vaut que pour ce navigateur ou ce téléphone. Les documents gardent leurs vraies couleurs.

## App Android

1. Compiler l’APK (voir plus bas), le copier sur le téléphone et l’ouvrir. Android demande d'autoriser l'installation depuis cette source.
2. Dans Cartafol, page « Téléphones », vérifier l'adresse du serveur puis afficher le code.
3. Viser le code avec l'app. Il sert une seule fois, pendant dix minutes.

Sans code : saisir dans l'app l'adresse du serveur et le mot de passe.

L'app scanne une page ou une pile, envoie, cherche, affiche et corrige. Sans réseau, les pages restent sur le téléphone et partent quand le serveur répond de nouveau. App ouverte, l'envoi reprend aussitôt. App fermée, Android choisit le moment : au mieux un essai par quart d'heure, parfois beaucoup moins selon la marque du téléphone. Les documents déjà ouverts restent lisibles hors ligne.

Le scanner utilise les services Google Play. Au premier scan, Google télécharge son module : il faut Internet cette fois-là. Sans ces services, l'app prend une photo simple.

Un téléphone relié voit tous les documents mais ne change pas les réglages du serveur. S'il est perdu, le retirer dans la page « Téléphones » : l'app efface ses copies dès qu'elle joint le serveur.

### Compiler l'APK

Il faut le JDK 17 et le SDK Android, avec `JAVA_HOME` et `ANDROID_HOME` définis.

```sh
cd mobile
npm install
node build.mjs
```

Sous Windows, si `ninja` signale un chemin de plus de 260 caractères, remplacer `ninja.exe` dans `cmake/3.22.1/bin` du SDK par la version 1.12 ou plus.

La première compilation crée la clé de signature dans `mobile/signing-key`. **Sauvegardez ce dossier** : sans cette clé, Android refuse les mises à jour, et il faut désinstaller l'app, ce qui efface les pages pas encore envoyées.

Pour publier une nouvelle version, augmenter `version` et `android.versionCode` dans `mobile/app.json`.

## Espaces

Un espace tient des documents à part, par exemple les personnels et les professionnels. Au départ il n'y en a qu'un, « Par défaut », et rien ne le montre.

Pour en créer un deuxième : page « Espaces » de l'interface web. Dès lors :

- **À l'envoi :** l'app Android, le navigateur et le bot Telegram demandent l'espace. L'app et le bot proposent le dernier choisi.
- **À la recherche :** tous les espaces par défaut, ou seulement ceux qu'on choisit.
- **Ensuite :** un document peut changer d'espace. Supprimer un espace déplace ses documents dans celui qu'on indique.

Les domaines sont communs à tous les espaces. Les espaces servent à trier, pas à limiter l'accès : chaque téléphone, compte Telegram et agent IA reliés les voient tous.

## Telegram

1. Dans Telegram, écrire à [@BotFather](https://t.me/BotFather), envoyer `/newbot` et choisir un nom.
2. Dans Cartafol, page « Telegram », coller le jeton reçu.
3. Afficher le code et le scanner avec le téléphone. Il sert une seule fois, pendant une heure.

| Dans la conversation | Effet |
| --- | --- |
| Envoyer une photo ou un album | Demande s'il y a une autre page. Quand vous touchez « Terminé », range le document et répond avec sa fiche |
| Envoyer un PDF | Le range aussitôt, ou demande l'espace s'il y en a plusieurs |
| Écrire quelques mots | Cherche et propose d'ouvrir le PDF |
| Répondre à un message du bot | Corrige ce document, par exemple « range-le dans Logement » |
| `/ajouter` | Envoie un long dossier en plusieurs fois |
| `/derniers`, `/verifier` | Derniers documents, questions en attente |
| `/langue`, `/aide` | Langue du bot, aide |

Tous les comptes reliés voient tous les documents. La page « Telegram » les liste et permet d'en retirer un.

Si le journal dit « Telegram est injoignable », vérifier la connexion du serveur à Internet et la présence d'un proxy.

Le serveur interroge Telegram : aucun port à ouvrir. Telegram garde les messages 24 heures si le serveur est éteint, et limite les fichiers reçus à 20 Mo.

## Agents IA (MCP)

Cartafol est un serveur [MCP](https://modelcontextprotocol.io) : un assistant comme Claude Code, Claude Desktop, Codex ou Cursor peut s'en servir.

1. Ouvrir Cartafol par l'adresse que l'agent utilisera, page « Agents IA ». Donner un nom à l'agent, choisir s'il peut modifier, puis créer l'accès.
2. Choisir votre application et copier le texte affiché : une commande ou un morceau de configuration. Il contient le jeton et n'est montré qu'une fois.
3. Demander, par exemple : « retrouve la garantie du lave-linge », « range cette facture dans Logement », « ajoute ce PDF à Cartafol ».

| Outil | Effet |
| --- | --- |
| `search_documents`, `list_documents` | Cherche par mots et par sens ; liste par domaine, période ou état |
| `get_document`, `view_page` | Lit le texte et les valeurs relevées ; montre l'image d'une page |
| `get_pdf_link` | Donne un lien vers le PDF, valable 15 minutes, sans mot de passe |
| `list_categories` | Liste les domaines et les espaces |
| `update_document` | Change le domaine, l'espace, le titre, l'émetteur, la date ou une valeur |
| `get_upload_link`, `add_document`, `get_upload` | Ajoute un document et suit sa lecture |

Les quatre outils des deux dernières lignes n'existent pas pour un agent en lecture seule. Aucun agent ne peut supprimer un document, ni toucher aux réglages, aux domaines ou aux autres accès. En retirer un, page « Agents IA », coupe aussi ses liens.

L'adresse est `/mcp`, en Streamable HTTP, avec l'en-tête `Authorization: Bearer <jeton>`. L'agent doit pouvoir joindre votre serveur. Les assistants qui se connectent depuis Internet, comme claude.ai ou ChatGPT dans un navigateur, demandent une adresse HTTPS publique, et souvent une connexion OAuth que Cartafol ne propose pas encore.

## Docker en détail

- **Mettre à jour :** `docker compose pull`, puis `docker compose up -d`. Avec `docker run` : `docker pull spanishst/cartafol:beta`, `docker rm -f cartafol`, puis la même commande `docker run`. Dans Portainer : « Recreate », avec « Re-pull image ». Le tag `beta` avance à chaque version publiée.
- **Sauvegarder** tout le volume de données avant chaque mise à jour, Cartafol arrêté. Il contient la base, les documents, les clés et le modèle de recherche local. Seul le dossier `models` peut être laissé de côté : il se retélécharge.
- **Mot de passe oublié :** `docker exec cartafol node server/src/cli.ts forget`, puis recharger la page. Jeton d'accès à l'API : `docker exec cartafol cat /data/token.txt`. Avec Docker Compose, écrire `docker compose exec` au lieu de `docker exec`.
- **HTTPS :** le port 8080 est en HTTP simple. Ne l'exposez pas sur Internet sans HTTPS devant.
- **Construire l'image soi-même**, par exemple sur ARM : `docker compose up -d --build` dans une copie de ce dépôt.

### Documents sur un NAS

La base de données doit rester sur un disque du serveur : sur un partage réseau, elle échoue avec « database is locked ». Les documents, eux, peuvent être ailleurs. Monter le partage sur le serveur, puis donner son dossier à Cartafol avec `CARTAFOL_FILES` :

```sh
docker run -d --name cartafol -p 8080:8080 --restart unless-stopped \
  -v cartafol_data:/data \
  -v /mnt/nas/documents:/documents -e CARTAFOL_FILES=/documents \
  spanishst/cartafol:beta
```

Dans `-v`, la gauche est le serveur et la droite le conteneur. Le conteneur écrit avec l'utilisateur 1000, qui doit avoir le droit d'écrire sur le partage. Les fichiers portent un nom choisi par Cartafol, pas leur titre : ne pas les renommer ni les déplacer.

- **Le NAS est éteint :** Cartafol refuse de démarrer, plutôt que de repartir dans un dossier vide. S'il s'éteint en cours de route, la lecture attend et reprend toute seule.
- **Sauvegardes :** les documents et le volume `cartafol_data` vont ensemble. L'un sans l'autre ne suffit pas.
- **Déjà des documents ?** Arrêter Cartafol et déplacer les dossiers `originals`, `pages` et `inbox` du dossier de données vers le nouveau avant d'ajouter le réglage.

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

## Savoir ce qui se passe

La page **Journal**, dans « Réglages », raconte tout ce que fait Cartafol, au fur et à mesure : fichiers reçus, pages lues, où chaque document a été rangé et pourquoi il y a un doute, chaque appel au modèle d'IA avec sa durée, ses jetons et son coût, les recherches, les connexions, les téléphones, les agents IA et les réglages. Ce qui se passe mal est signalé : *attention* se règle tout seul, une *erreur* a besoin de vous, et le menu compte celles que vous n'avez pas vues. Un problème qui dure tient sur une seule ligne, qui compte ses répétitions.

Chaque document a son **Historique**. Le journal se télécharge, pour le joindre à un rapport de bug. Il est gardé 90 jours (`LOG_DAYS`) et contient des noms de fichiers et des titres, mais jamais le contenu d'un document, les mots que vous cherchez, ni une clé. Les mêmes lignes apparaissent dans `docker compose logs`.

## Confidentialité

Les pages, le texte lu et les recherches sont envoyés au service d'IA que vous choisissez. Deux bonnes options :

- **Un modèle local :** rien n'est envoyé à un fournisseur d'IA. Qwen4 35B A3B fonctionne bien pour cette tâche. Page « Moteur IA », saisir l'adresse de votre serveur, qui doit être compatible avec l'API d'OpenAI, accepter les images et respecter un schéma JSON. S'il ne demande pas de clé, saisir un texte quelconque. La recherche par le sens demande aussi un modèle d'embeddings d'au moins 1 024 dimensions, par exemple Qwen3 Embedding 8B. Il peut tourner sur le même serveur ou sur un autre : voir plus bas. Avec Docker, `localhost` désigne le conteneur : saisir l'adresse de la machine.
- **Un service comme OpenRouter, en ZDR strict (zero data retention, aucune conservation des données) :** dans votre workspace, régler le [guardrail](https://openrouter.ai/workspaces/default/guardrails) par défaut pour imposer le ZDR à tous les groupes de modèles, et choisir « ZDR only » pour refuser aussi la conservation à des fins de sécurité. La règle vaut alors pour toutes les demandes, quelle que soit l'application.

Le modèle d'embeddings peut passer par un autre service, avec sa propre adresse et sa propre clé : page « Moteur IA », « Recherche par le sens », « Un autre service ». Par défaut, c'est le même que pour la lecture. Ce service reçoit le texte de vos documents et vos recherches, jamais les images.

Avec « Sur ce serveur », la recherche par le sens se passe de service et de clé : Cartafol télécharge une seule fois un modèle depuis Hugging Face dans son dossier de données et le fait tourner sur le processeur. Trois au choix :

| Modèle | Téléchargement | Mémoire | Une page pleine, sur 2 cœurs | Bon document en premier |
|---|---|---|---|---|
| [Multilingual E5 Small](https://huggingface.co/Xenova/multilingual-e5-small) | 135 Mo | 450 Mo | 0,3 s | 45 sur 65 |
| [EmbeddingGemma 300M](https://huggingface.co/onnx-community/embeddinggemma-300m-ONNX), recommandé | 219 Mo | 450 Mo | 2 s | 59 sur 65 |
| [EmbeddingGemma 300M, non compressé](https://huggingface.co/onnx-community/embeddinggemma-300m-ONNX) | 1,3 Go | 750 Mo | 2 s | 61 sur 65 |

La dernière colonne vient de 65 recherches d'essai dans des papiers inventés ; le modèle en ligne par défaut en réussit 63. EmbeddingGemma est soumis aux [conditions de Gemma](https://ai.google.dev/gemma/terms). La mémoire est rendue après 30 minutes sans recherche. Les rapports d'utilisation qu'ONNX Runtime envoie à Microsoft sont coupés. La lecture des documents passe toujours par le modèle choisi plus haut.

Avec OpenRouter, Cartafol le demande déjà à chaque envoi : il n'accepte que les fournisseurs déclarés sans conservation des données (`zdr`) et sans collecte (`data_collection: deny`). Ce sont des engagements des fournisseurs, pas une garantie technique : pour les papiers les plus sensibles, préférer un modèle local.

Une conversation avec un bot Telegram passe par les serveurs de Telegram, sans chiffrement de bout en bout. Un réglage de la page « Telegram » efface vos photos de la conversation après classement.

Un agent IA relié envoie ce qu'il lit dans Cartafol au service qui le fait marcher, avec les règles de ce service. Un document reçu peut aussi contenir un texte écrit pour tromper une IA : pour limiter les conséquences, relier l'agent en lecture seule.

L'app Android garde les cent derniers documents ouverts sur le téléphone. Elle accepte les adresses en HTTP, qui ne sont pas chiffrées : à réserver au réseau de la maison. Le scanner de Google traite les images sur le téléphone, mais envoie à Google des statistiques d'usage.

`.env`, `data`, `bench/data`, `bench/results` et `mobile/signing-key` sont exclus de Git.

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

Pour l'app : `npm run types` dans `mobile`, puis, avec un émulateur Android démarré, `node build.mjs --emulator` et `node test/emulator.ts cartafol-1.2.1-emulator.apk`.

## Licence

[MIT](LICENSE)
