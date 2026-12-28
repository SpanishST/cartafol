[Documentation](README.md) · [English](../en/installation.md)

# Installation

## Docker

Une seule commande, rien à préparer :

```sh
docker run -d --name cartafol -p 8080:8080 -v cartafol_data:/data --restart unless-stopped spanishst/cartafol:latest
```

Ouvrir ensuite http://adresse-du-serveur:8080 et suivre les [premiers pas](#premiers-pas). L'image est sur Docker Hub : [`spanishst/cartafol`](https://hub.docker.com/r/spanishst/cartafol). Elle tourne sur les machines Intel et AMD 64 bits (`linux/amd64`) et ARM 64 bits (`linux/arm64`), comme un Raspberry Pi avec un système 64 bits.

Ou avec Docker Compose : mettre ceci dans un fichier `compose.yaml`, puis lancer `docker compose up -d`.

```yaml
services:
  cartafol:
    image: spanishst/cartafol:latest
    restart: unless-stopped
    ports: ["8080:8080"]
    volumes: ["data:/data"]
volumes:
  data:
```

Vos documents et vos réglages sont dans le volume, pas dans le conteneur : une mise à jour les garde.

### Documents sur un NAS

La base de données doit rester sur un disque du serveur : sur un partage réseau, elle échoue avec « database is locked ». Les documents, eux, peuvent être ailleurs. Monter le partage sur le serveur, puis donner son dossier à Cartafol avec `CARTAFOL_FILES` :

```sh
docker run -d --name cartafol -p 8080:8080 --restart unless-stopped \
  -v cartafol_data:/data \
  -v /mnt/nas/documents:/documents -e CARTAFOL_FILES=/documents \
  spanishst/cartafol:latest
```

Dans `-v`, la gauche est le serveur et la droite le conteneur. Le conteneur écrit avec l'utilisateur 1000, qui doit avoir le droit d'écrire sur le partage. Les fichiers portent un nom choisi par Cartafol, pas leur titre : ne pas les renommer ni les déplacer.

- **Le NAS est éteint :** Cartafol refuse de démarrer, plutôt que de repartir dans un dossier vide. S'il s'éteint en cours de route, la lecture attend et reprend toute seule.
- **Sauvegardes :** les documents et le volume `cartafol_data` vont ensemble. L'un sans l'autre ne suffit pas.
- **Déjà des documents ?** Arrêter Cartafol et déplacer les dossiers `originals`, `pages` et `inbox` du dossier de données vers le nouveau avant d'ajouter le réglage.

### Mises à jour, sauvegardes, mot de passe

- **Mettre à jour :** `docker compose pull`, puis `docker compose up -d`. Avec `docker run` : `docker pull spanishst/cartafol:latest`, `docker rm -f cartafol`, puis la même commande `docker run`. Dans Portainer : « Recreate », avec « Re-pull image ». Le tag `latest` avance à chaque version publiée. Pour rester sur une version et choisir quand en changer, utiliser son numéro, comme `1.5.0`. Le tag `beta` reçoit les changements avant qu'ils ne soient publiés en version.
- **Sauvegarder** tout le volume de données avant chaque mise à jour, Cartafol arrêté. Il contient la base, les documents, les clés et le modèle de recherche local. Seul le dossier `models` peut être laissé de côté : il se retélécharge.
- **Mot de passe oublié :** `docker exec cartafol node server/src/cli.ts forget`, puis recharger la page. Jeton d'accès à l'API : `docker exec cartafol cat /data/token.txt`. Avec Docker Compose, écrire `docker compose exec` au lieu de `docker exec`.
- **HTTPS :** le port 8080 est en HTTP simple. Ne l'exposez pas sur Internet sans HTTPS devant.
- **Construire l'image soi-même :** `docker compose up -d --build` dans une copie de ce dépôt.

## Sans Docker

Il faut Node.js 24 ou plus et une copie de ce dépôt. Lancer `npm install`, puis `npm start`.

Mot de passe oublié : `npm run cli forget`, serveur lancé, puis recharger la page.

## Premiers pas

1. Ouvrir http://adresse-du-serveur:8080 (ou http://localhost:8080 sur la même machine) et choisir un mot de passe. **Le premier qui ouvre la page le choisit** : faites-le tout de suite. Choisir ensuite la langue de rangement : domaines, espace de départ, titres.
2. Menu « Réglages », page « Moteur IA » : coller une clé [OpenRouter](https://openrouter.ai/settings/keys), puis « Enregistrer et tester ».
3. Déposer une photo ou un PDF n'importe où sur la page.

## Fichier de réglages

Les réglages peuvent aussi venir d'un fichier `.env`, voir [`.env.example`](../../.env.example). Ce qui est enregistré dans l'interface l'emporte. Les clés y sont chiffrées avec `data/secret-key` : sauvegardez tout le dossier `data`.
