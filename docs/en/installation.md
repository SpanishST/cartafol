[Documentation](README.md) · [Français](../fr/installation.md)

# Installation

## Docker

One command, nothing to prepare:

```sh
docker run -d --name cartafol -p 8080:8080 -v cartafol_data:/data --restart unless-stopped spanishst/cartafol:latest
```

Then open http://server-address:8080 and follow the [first steps](#first-steps). The image is on Docker Hub: [`spanishst/cartafol`](https://hub.docker.com/r/spanishst/cartafol). It runs on 64-bit Intel and AMD machines (`linux/amd64`) and on 64-bit ARM ones (`linux/arm64`), such as a Raspberry Pi with a 64-bit system.

Or with Docker Compose: put this in a `compose.yaml` file, then run `docker compose up -d`.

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

Your documents and settings are in the volume, not in the container: updating keeps them.

### Documents on a NAS

The database must stay on a disk of the server: on a network share, it fails with “database is locked”. The documents can live elsewhere. Mount the share on the server, then give its folder to Cartafol with `CARTAFOL_FILES`:

```sh
docker run -d --name cartafol -p 8080:8080 --restart unless-stopped \
  -v cartafol_data:/data \
  -v /mnt/nas/documents:/documents -e CARTAFOL_FILES=/documents \
  spanishst/cartafol:latest
```

In `-v`, the left side is the server and the right side is the container. The container writes as user 1000, who needs write access to the share. The files are named by Cartafol, not by title: do not rename or move them.

- **The NAS is off:** Cartafol refuses to start rather than begin again in an empty folder. If it goes off while running, reading waits and resumes by itself.
- **Backups:** the documents and the `cartafol_data` volume go together. One without the other is not enough.
- **Already have documents?** Stop Cartafol and move the folders `originals`, `pages` and `inbox` from the data folder to the new one before adding the setting.

### Updates, backups, password

- **Update:** `docker compose pull`, then `docker compose up -d`. With `docker run`: `docker pull spanishst/cartafol:latest`, `docker rm -f cartafol`, then the same `docker run` command again. In Portainer: “Recreate”, with “Re-pull image”. The `latest` tag moves with each published version. To stay on one and choose when to change, use its number, such as `1.5.0`. The `beta` tag gets the changes before they are published as a version.
- **Back up** the whole data volume before each update, with Cartafol stopped. It holds the database, the documents, the keys and the local search model. Only the `models` folder can be left out: it is downloaded again.
- **Forgotten password:** `docker exec cartafol node server/src/cli.ts forget`, then reload the page. API access token: `docker exec cartafol cat /data/token.txt`. With Docker Compose, write `docker compose exec` instead of `docker exec`.
- **HTTPS:** port 8080 is plain HTTP. Do not expose it to the Internet without HTTPS in front.
- **Build the image yourself:** `docker compose up -d --build` in a copy of this repository.

## Without Docker

You need Node.js 24 or later and a copy of this repository. Run `npm install`, then `npm start`.

Forgotten password: run `npm run cli forget` while the server is running, then reload the page.

## First steps

1. Open http://server-address:8080 (or http://localhost:8080 on the same machine) and choose a password. **Whoever opens the page first chooses it**, so do it right away. Then pick the filing language: categories, starting space, titles.
2. In the menu, open “Settings”, then “AI engine”. Paste an [OpenRouter](https://openrouter.ai/settings/keys) key, then “Save and test”.
3. Drop a photo or a PDF anywhere on the page.

## Settings file

Settings can also come from a `.env` file, see [`.env.example`](../../.env.example). What you save in the web interface wins. Keys saved there are encrypted with `data/secret-key`, so back up the whole `data` folder.
