[Documentation](README.md) · [English](../en/ai-engine.md)

# Moteur IA

Cartafol a besoin d'un modèle qui lit les images. Tout se règle page « Moteur IA », dans « Réglages ». « Modèle pour classer » est facultatif : il choisit le domaine, le titre et les dates à partir du texte lu. S'il est vide, le même modèle fait les deux.

## Un service en ligne

Le plus simple : coller une clé [OpenRouter](https://openrouter.ai/settings/keys), puis « Enregistrer et tester ». Un autre service compatible avec l'API d'OpenAI marche aussi : changer l'adresse du service. Pour limiter ce que le service conserve, voir [Confidentialité](privacy.md).

## Un modèle sur votre machine

Rien n'est envoyé à un fournisseur d'IA. Qwen4 35B A3B fonctionne bien pour cette tâche. Page « Moteur IA », saisir l'adresse de votre serveur, qui doit être compatible avec l'API d'OpenAI, accepter les images et respecter un schéma JSON. S'il ne demande pas de clé, saisir un texte quelconque. La recherche par le sens demande aussi un modèle d'embeddings d'au moins 1 024 dimensions, par exemple Qwen3 Embedding 8B. Il peut tourner sur le même serveur ou sur un autre : voir plus bas. Avec Docker, `localhost` désigne le conteneur : saisir l'adresse de la machine.

## Recherche par le sens

Le modèle d'embeddings peut passer par un autre service, avec sa propre adresse et sa propre clé : page « Moteur IA », « Recherche par le sens », « Un autre service ». Par défaut, c'est le même que pour la lecture. Ce service reçoit le texte de vos documents et vos recherches, jamais les images.

Avec « Sur ce serveur », la recherche par le sens se passe de service et de clé : Cartafol télécharge une seule fois un modèle depuis Hugging Face dans son dossier de données et le fait tourner sur le processeur. Trois au choix :

| Modèle | Téléchargement | Mémoire | Une page pleine, sur 2 cœurs | Bon document en premier |
|---|---|---|---|---|
| [Multilingual E5 Small](https://huggingface.co/Xenova/multilingual-e5-small) | 135 Mo | 450 Mo | 0,3 s | 45 sur 65 |
| [EmbeddingGemma 300M](https://huggingface.co/onnx-community/embeddinggemma-300m-ONNX), recommandé | 219 Mo | 450 Mo | 2 s | 59 sur 65 |
| [EmbeddingGemma 300M, non compressé](https://huggingface.co/onnx-community/embeddinggemma-300m-ONNX) | 1,3 Go | 750 Mo | 2 s | 61 sur 65 |

La dernière colonne vient de 65 recherches d'essai dans des papiers inventés ; le modèle en ligne par défaut en réussit 63. EmbeddingGemma est soumis aux [conditions de Gemma](https://ai.google.dev/gemma/terms). La mémoire est rendue après 30 minutes sans recherche. Les rapports d'utilisation qu'ONNX Runtime envoie à Microsoft sont coupés. La lecture des documents passe toujours par le modèle choisi plus haut.
