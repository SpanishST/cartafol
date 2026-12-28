[Documentation](README.md) · [English](../en/privacy.md)

# Confidentialité

## Le service d'IA

Les pages, le texte lu et les recherches sont envoyés au service d'IA que vous choisissez. Deux bonnes options :

- **Un modèle local :** rien n'est envoyé à un fournisseur d'IA. Voir [Moteur IA](ai-engine.md#un-modèle-sur-votre-machine).
- **Un service comme OpenRouter, en ZDR strict (zero data retention, aucune conservation des données) :** dans votre workspace, régler le [guardrail](https://openrouter.ai/workspaces/default/guardrails) par défaut pour imposer le ZDR à tous les groupes de modèles, et choisir « ZDR only » pour refuser aussi la conservation à des fins de sécurité. La règle vaut alors pour toutes les demandes, quelle que soit l'application.

Avec OpenRouter, Cartafol le demande déjà à chaque envoi : il n'accepte que les fournisseurs déclarés sans conservation des données (`zdr`) et sans collecte (`data_collection: deny`). Ce sont des engagements des fournisseurs, pas une garantie technique : pour les papiers les plus sensibles, préférer un modèle local.

## Telegram

Une conversation avec un bot Telegram passe par les serveurs de Telegram, sans chiffrement de bout en bout. Un réglage de la page « Telegram » efface vos photos de la conversation après classement.

## Agents IA

Un agent IA relié envoie ce qu'il lit dans Cartafol au service qui le fait marcher, avec les règles de ce service. Un document reçu peut aussi contenir un texte écrit pour tromper une IA : pour limiter les conséquences, relier l'agent en lecture seule.

## App Android

L'app Android garde les cent derniers documents ouverts sur le téléphone. Elle accepte les adresses en HTTP, qui ne sont pas chiffrées : à réserver au réseau de la maison. Le scanner de Google traite les images sur le téléphone, mais envoie à Google des statistiques d'usage.

## Dans une copie du dépôt

`.env`, `data`, `bench/data`, `bench/results` et `mobile/signing-key` sont exclus de Git.
