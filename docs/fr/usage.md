[Documentation](README.md) · [English](../en/usage.md)

# Utiliser Cartafol

## Envoyer des documents

Les images ajoutées ensemble sont lues dans l'ordre de leurs noms, et l'IA sépare les documents. Chaque PDF est lu à part.

Quand une photo montre une feuille posée sur une table, l'IA donne aussi ses quatre coins, et le serveur la découpe et la redresse. Si le résultat est raté, un bouton sur la page du document remet la photo entière. Le fichier d'origine est toujours gardé.

Sans clé, les envois sont gardés et lus dès que la clé est renseignée.

## Espaces

Un espace tient des documents à part, par exemple les personnels et les professionnels. Au départ il n'y en a qu'un, « Par défaut », et rien ne le montre.

Pour en créer un deuxième : page « Espaces » de l'interface web. Dès lors :

- **À l'envoi :** l'app Android, le navigateur et le bot Telegram demandent l'espace. L'app et le bot proposent le dernier choisi.
- **À la recherche :** tous les espaces par défaut, ou seulement ceux qu'on choisit.
- **Ensuite :** un document peut changer d'espace. Supprimer un espace déplace ses documents dans celui qu'on indique.

Les domaines sont communs à tous les espaces. Les espaces servent à trier, pas à limiter l'accès : chaque téléphone, compte Telegram et agent IA reliés les voient tous.

## Langues

- **Interface :** chaque navigateur, téléphone et compte Telegram a sa langue. C'est celle de l'appareil, jusqu'à ce qu'on en choisisse une autre : page « Compte » sur le web, « Réglages » dans l'app, `/langue` dans Telegram.
- **Fiches :** l'IA écrit les titres et les descriptions dans une seule langue, commune à tous. Cartafol la demande juste après le premier mot de passe. Elle se change ensuite page « Moteur IA », ou avec `CARTAFOL_LANGUAGE` dans `.env`, et la question n'est alors pas posée. Les domaines et l'espace de départ suivent, sauf ceux qui ont été modifiés.

## Mode sombre

Le web et l'app suivent l'appareil. Pour choisir soi-même clair ou sombre : page « Compte » sur le web, « Réglages » dans l'app. Le choix ne vaut que pour ce navigateur ou ce téléphone. Les documents gardent leurs vraies couleurs.

## Savoir ce qui se passe

La page **Journal**, dans « Réglages », raconte tout ce que fait Cartafol, au fur et à mesure : fichiers reçus, pages lues, où chaque document a été rangé et pourquoi il y a un doute, chaque appel au modèle d'IA avec sa durée, ses jetons et son coût, les recherches, les connexions, les téléphones, les agents IA et les réglages. Ce qui se passe mal est signalé : *attention* se règle tout seul, une *erreur* a besoin de vous, et le menu compte celles que vous n'avez pas vues. Un problème qui dure tient sur une seule ligne, qui compte ses répétitions.

Chaque document a son **Historique**. Le journal se télécharge, pour le joindre à un rapport de bug. Il est gardé 90 jours (`LOG_DAYS`) et contient des noms de fichiers et des titres, mais jamais le contenu d'un document, les mots que vous cherchez, ni une clé. Les mêmes lignes apparaissent dans `docker compose logs`, toujours en anglais.

## Ligne de commande

Dans une copie du dépôt, serveur lancé :

| Commande | Effet |
| --- | --- |
| `npm run cli send photo1.jpg photo2.jpg` | Envoie les fichiers ensemble |
| `npm run cli search machine à laver` | Cherche par mots et par sens |
| `npm run cli -- send contrat.pdf --space=Pro` | Envoie dans un espace. Marche aussi avec `search` |
| `npm run cli show 3` | Affiche le document 3 : contenu et champs lus |
