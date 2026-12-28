[English](../en/README.md)

# Documentation de Cartafol

**Shoot and forget : une photo, et c'est rangé.**

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../images/cartafol-fr-dark.webp">
  <img src="../images/cartafol-fr-light.webp" alt="Cartafol dans un navigateur, avec les documents en grille, et l'app Android">
</picture>

Cartafol garde vos papiers personnels sur votre propre serveur. Un modèle d'IA lit chaque page, donne un titre au document, relève l'émetteur, les dates et les montants, le classe et le rend facile à retrouver. Il n'y a rien à nommer, à étiqueter ni à remplir.

- **Photographier :** une page ou toute une pile, avec l'app Android ou dans une discussion Telegram. L'IA trouve où commence et où finit chaque document. On peut aussi déposer des fichiers dans le navigateur.
- **Oublier :** sans réseau, l'app garde les pages et les envoie plus tard. Cartafol ne pose une question qu'en cas de doute, par exemple pour une date difficile à lire.
- **Retrouver :** la recherche se fait avec vos mots. « Machine à laver en panne » peut faire ressortir la garantie, même si le mot « panne » n'y figure pas.
- **Demander :** Claude, OpenClaw, Hermes ou un autre [agent IA](ai-agents.md) peut chercher, lire, ranger et ajouter des documents à votre place.

« Cartafol » veut dire « dossier » en galicien. Tout existe en français, anglais, espagnol, galicien, italien et allemand.

Pour commencer : [Installation](installation.md).

## Tout depuis Telegram, où que vous soyez

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../images/telegram-fr-dark.webp">
  <img src="../images/telegram-fr-light.webp" alt="Trois discussions Telegram avec Cartafol : une facture photographiée et rangée toute seule, une question sur une date peu lisible, et une recherche qui retrouve une garantie">
</picture>

Envoyez une photo, le document est rangé. Demandez-le avec vos mots, le PDF revient.

- **Ni VPN, ni Tailscale, ni port à ouvrir.** C'est votre serveur qui appelle Telegram, jamais l'inverse : le bot marche de partout, même si Cartafol n'est joignable qu'à la maison.
- **Rien à installer.** À la maison, tous ceux qui ont déjà Telegram peuvent s'en servir.
- **Seulement pour vous.** Le bot ignore tous les comptes que vous n'avez pas reliés.

Créez le bot avec @BotFather, collez son jeton dans Cartafol, scannez un code : voir [Telegram](telegram.md). Les messages passent par les serveurs de Telegram, sans chiffrement de bout en bout : pour les papiers les plus sensibles, préférer le navigateur ou l'app Android.

## Une mémoire documentaire pour vos assistants IA

Cartafol est un serveur [MCP](https://modelcontextprotocol.io). Reliez Claude, Codex, Cursor, [OpenClaw](https://openclaw.ai) ou [Hermes](https://hermes-agent.nousresearch.com), et votre assistant cherche dans vos papiers au lieu de vous poser la question :

> **Vous :** Le lave-linge fuit. Il est encore sous garantie ?
>
> **Votre assistant :** Oui, jusqu'au 3 septembre 2028. La garantie des Magasins Verdier couvre les pièces et la main-d'œuvre pendant 24 mois, certificat 40-218. Voici le PDF.

- **Il retrouve** les documents par le sens, lit le texte et les valeurs, et vous donne le PDF.
- **Il range** aussi, si vous l'autorisez : ajouter un document, corriger une date, changer de domaine.
- **Vous gardez la main.** Chaque assistant a son propre accès, en lecture seule si vous préférez, que vous pouvez retirer à tout moment. Aucun ne peut supprimer un document.

La page « Agents IA » prépare le texte à coller dans chaque application : voir [Agents IA](ai-agents.md). Ce qu'un assistant lit est envoyé au service d'IA qui le fait marcher.

## Les pages

| Page | Ce qu'on y trouve |
| --- | --- |
| [Installation](installation.md) | Docker, documents sur un NAS, mises à jour, sauvegardes, mot de passe oublié |
| [Utiliser Cartafol](usage.md) | Envoi, espaces, langues, mode sombre, journal, ligne de commande |
| [Moteur IA](ai-engine.md) | OpenRouter ou un modèle local, recherche par le sens sur votre serveur |
| [Confidentialité](privacy.md) | Ce qui sort de votre serveur, et comment le limiter |
| [App Android](android.md) | Installer l'app et relier un téléphone |
| [Telegram](telegram.md) | Créer le bot et ce qu'il sait faire |
| [Agents IA (MCP)](ai-agents.md) | Relier Claude, Codex, Cursor, OpenClaw ou Hermes |
| [Développement](development.md) | Organisation du projet, tests, compilation de l'APK, ajout d'une langue, comparaison des modèles |

## Quelle différence avec Paperless-ngx ?

[Paperless-ngx](https://github.com/paperless-ngx/paperless-ngx) est une archive complète, que l'on façonne à son goût : étiquettes, correspondants, types de documents, champs personnalisés, règles automatiques. Cartafol fait le choix inverse : le moins de décisions possible.

| | Paperless-ngx | Cartafol |
| --- | --- | --- |
| Idéal pour | Construire et affiner une archive | Se débarrasser de la pile de papiers |
| Classement | Vos étiquettes, vos types, vos règles | Quelques domaines, choisis par l'IA |
| Lecture | OCR sur votre serveur | Un modèle de vision, en ligne ou sur votre machine |
| Votre part | Régler, puis vérifier et affiner | Prendre la photo, lever les rares doutes |

Cette simplicité a un prix : par défaut, vos pages sont envoyées à un modèle en ligne, chacune coûte un peu, et il y a bien moins de réglages. Un [modèle local](ai-engine.md#un-modèle-sur-votre-machine) évite les deux premiers points, si votre machine peut le faire tourner. Si vous aimez organiser à votre façon, choisissez Paperless-ngx.
