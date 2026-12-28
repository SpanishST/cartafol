[Documentation](README.md) · [English](../en/telegram.md)

# Telegram

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../images/telegram-fr-dark.webp">
  <img src="../images/telegram-fr-light.webp" alt="Trois discussions Telegram avec Cartafol : une facture photographiée et rangée toute seule, une question sur une date peu lisible, et une recherche qui retrouve une garantie">
</picture>

Le bot marche de partout, sans VPN ni port ouvert : c'est votre serveur qui appelle Telegram, jamais l'inverse. Le navigateur et l'app Android, eux, doivent pouvoir joindre votre serveur.

## Relier le bot

1. Dans Telegram, écrire à [@BotFather](https://t.me/BotFather), envoyer `/newbot` et choisir un nom.
2. Dans Cartafol, page « Telegram », coller le jeton reçu.
3. Afficher le code et le scanner avec le téléphone. Il sert une seule fois, pendant une heure.

## Dans la conversation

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

Telegram garde les messages 24 heures si le serveur est éteint, et limite les fichiers reçus à 20 Mo.
