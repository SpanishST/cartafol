<img src="web/public/icon.svg" width="96" alt="">

# Cartafol

**Shoot and forget.** Take a photo of a paper, and you are done. [Lire en français](README.fr.md)

Cartafol is a self-hosted home for your personal documents. An AI model reads each page, gives the document a title, finds the sender, dates and amounts, files it and makes it searchable. You have nothing to name, tag or fill in.

- **Shoot:** one page or a whole pile, with the Android app or in a Telegram chat. The AI works out where each document starts and ends. You can also drop files in the browser.
- **Forget:** without a network, the app keeps the pages and sends them later. Cartafol only asks you something when it has a doubt, such as a date that is hard to read.
- **Find:** search with your own words. “Broken washing machine” can bring up the warranty, even if the paper never says “broken”.
- **Ask:** Claude, Codex or another [AI agent](#ai-agents-mcp) can search, read, file and add documents for you.

“Cartafol” means “folder” in Galician. Everything is available in English, French, Spanish, Galician, Italian and German.

<a href="https://buymeacoffee.com/spanishst"><img src="https://cdn.buymeacoffee.com/buttons/v2/default-yellow.png" height="45" alt="Buy me a coffee"></a>

## Installation

### With Docker (recommended)

One command, nothing to prepare:

```sh
docker run -d --name cartafol -p 8080:8080 -v cartafol_data:/data --restart unless-stopped spanishst/cartafol:beta
```

Then open http://server-address:8080 and follow the [first steps](#first-steps). The image is on Docker Hub: [`spanishst/cartafol`](https://hub.docker.com/r/spanishst/cartafol). It runs on 64-bit Intel and AMD machines, not on ARM yet.

Or with Docker Compose: put this in a `compose.yaml` file, then run `docker compose up -d`.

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

Your documents and settings are in the volume, not in the container: updating keeps them. To put the documents on a NAS, to update or to back up, see [More about Docker](#more-about-docker).

### Without Docker

You need Node.js 24 or later and a copy of this repository. Run `npm install`, then `npm start`.

Forgotten password: run `npm run cli forget` while the server is running, then reload the page.

### First steps

1. Open http://server-address:8080 (or http://localhost:8080 on the same machine) and choose a password. **Whoever opens the page first chooses it**, so do it right away. Then pick the filing language: categories, starting space, titles.
2. In the menu, open “Settings”, then “AI engine”. Paste an [OpenRouter](https://openrouter.ai/settings/keys) key, then “Save and test”.
3. Drop a photo or a PDF anywhere on the page.

## How is it different from Paperless-ngx?

[Paperless-ngx](https://github.com/paperless-ngx/paperless-ngx) is a complete archive that you shape to your needs, with tags, correspondents, document types, custom fields and workflows. Cartafol makes the opposite choice: as few decisions as possible.

| | Paperless-ngx | Cartafol |
| --- | --- | --- |
| Best for | Building and fine-tuning an archive | Getting rid of the pile of paper |
| Filing | Your tags, types and rules | A few categories, chosen by the AI |
| Reading | OCR on your server | A vision model, online or on your machine |
| Your part | Set it up, then check and refine | Take the photo, settle the rare doubt |

The price of this simplicity: by default your pages are sent to an online model, each one costs a little, and there are far fewer settings. A [local model](#privacy) avoids the first two, if your machine can run it. If you like to organise things your way, choose Paperless-ngx.

## Using it

Images added together are read in the order of their names, and the AI splits them into documents. Each PDF is read on its own.

When a photo shows a sheet lying on a table, the AI also gives its four corners, and the server crops and straightens it. If the result is wrong, the document page has a button to restore the whole photo. The original file is always kept.

Settings can also come from a `.env` file, see `.env.example`. What you save in the web interface wins. Keys saved there are encrypted with `data/secret-key`, so back up the whole `data` folder.

From the command line:

| Command | Effect |
| --- | --- |
| `npm run cli send photo1.jpg photo2.jpg` | Sends the files together |
| `npm run cli search washing machine` | Searches by words and by meaning |
| `npm run cli -- send contract.pdf --space=Work` | Sends to a space. Also works with `search` |
| `npm run cli show 3` | Shows document 3: its text and the fields read |

Without a key, uploads are kept and read as soon as you enter one.

## Languages

- **Interface:** each browser, phone and Telegram account has its own language. It follows the device until you choose another one: “Account” page on the web, “Settings” in the app, `/language` in Telegram.
- **Records:** titles and descriptions are written by the AI in a single language, shared by everyone. Cartafol asks for it right after the first password. Change it later on the “AI engine” page, or with `CARTAFOL_LANGUAGE` in `.env`, in which case the question is not asked. The starting categories and space follow, unless you have edited them.

### Add a language

Each language is a single file in `core/src/shared/locales`: texts, plurals, number and date formats, starting categories, and what the AI needs to write in it. For Portuguese:

1. Copy `es.ts` to `pt.ts` and translate it. The keys are the English texts: leave them as they are.
2. Add `pt` to `LANGUAGES` in `core/src/shared/i18n.ts`, and to `core/src/shared/translations.ts`.
3. Run `npm run types` and `npm test`: they check placeholders, tags, plural forms and categories.

The language then appears in the web interface, the app, Telegram and the AI prompts. A partial translation works: missing texts are shown in English. `npm run languages` shows the progress of each language, and `npm run languages -- pt` lists what is missing. Regions such as `pt-BR` are supported. Right-to-left languages are not: the screens would need work first.

## Dark mode

The web interface and the app follow the device. To choose light or dark yourself: “Account” page on the web, “Settings” in the app. The choice applies to that browser or phone only. Documents keep their real colours.

## Android app

1. Build the APK (see below), copy it to the phone and open it. Android asks you to allow installation from this source.
2. In Cartafol, on the “Phones” page, check the server address, then show the code.
3. Scan the code with the app. It works once, for ten minutes.

Without the code, type the server address and the password in the app.

The app scans one page or a whole pile, sends, searches, shows and corrects. Without a network, pages stay on the phone and leave when the server answers again. With the app open, sending resumes at once. With the app closed, Android picks the moment: at best one attempt every fifteen minutes, sometimes far fewer depending on the brand. Documents you have already opened stay readable offline.

The scanner relies on Google Play services. On the first scan, Google downloads its module, which needs Internet access. Without these services, the app takes a plain photo.

A linked phone sees every document but cannot change the server settings. If it is lost, remove it on the “Phones” page: the app erases its copies as soon as it reaches the server.

### Building the APK

You need JDK 17 and the Android SDK, with `JAVA_HOME` and `ANDROID_HOME` set.

```sh
cd mobile
npm install
node build.mjs
```

On Windows, if `ninja` complains about a path longer than 260 characters, replace `ninja.exe` in the SDK’s `cmake/3.22.1/bin` with version 1.12 or later.

The first build creates the signing key in `mobile/signing-key`. **Back up this folder.** Without the key, Android refuses updates and the app has to be uninstalled, which erases pages not sent yet.

To publish a new version, raise `version` and `android.versionCode` in `mobile/app.json`.

## Spaces

A space keeps some documents apart, for example personal and work ones. Everything starts in a single space, “Default”, and nothing mentions it.

Create a second one on the “Spaces” page of the web interface. From then on:

- **When sending:** the Android app, the browser and the Telegram bot ask which space to use. The app and the bot suggest the last one you chose.
- **When searching:** all spaces by default, or only the ones you pick.
- **Afterwards:** a document can move to another space. Deleting a space moves its documents to the one you choose.

Categories are shared by all spaces. Spaces are for sorting, not for access control: every linked phone, Telegram account and AI agent sees all of them.

## Telegram

1. In Telegram, write to [@BotFather](https://t.me/BotFather), send `/newbot` and choose a name.
2. In Cartafol, on the “Telegram” page, paste the token you receive.
3. Show the code and scan it with your phone. It works once, for one hour.

| In the chat | Effect |
| --- | --- |
| Send a photo or an album | Asks whether there is another page. When you tap “Done”, files the document and replies with its record |
| Send a PDF | Files it straight away, or asks for the space if there are several |
| Write a few words | Searches and offers to open the PDF |
| Reply to a message from the bot | Corrects that document, for example “move it to Housing” |
| `/add` | Sends a long document in several goes |
| `/recent`, `/review` | Latest documents, pending questions |
| `/language`, `/help` | Bot language, help |

The French commands work too, whatever the language. Every linked account sees every document. The “Telegram” page lists the accounts and lets you remove one.

If the log says “Telegram cannot be reached”, check the server’s Internet connection and whether it goes through a proxy.

The server polls Telegram, so there is no port to open. Telegram keeps messages for 24 hours when the server is off, and limits received files to 20 MB.

## AI agents (MCP)

Cartafol is an [MCP](https://modelcontextprotocol.io) server: an assistant such as Claude Code, Claude Desktop, Codex or Cursor can use it.

1. Open Cartafol at the address the agent will use, on the “AI agents” page. Name the agent, choose whether it can make changes, then create the access.
2. Choose your application and copy the text shown: a command or a piece of configuration. It contains the token and is shown only once.
3. Ask, for example: “find the washing machine warranty”, “file this bill under Housing”, “add this PDF to Cartafol”.

| Tool | Effect |
| --- | --- |
| `search_documents`, `list_documents` | Searches by words and by meaning; lists by category, period or status |
| `get_document`, `view_page` | Reads the text and the extracted values; shows the image of a page |
| `get_pdf_link` | Gives a link to the PDF, valid for 15 minutes, without a password |
| `list_categories` | Lists the categories and spaces |
| `update_document` | Changes the category, space, title, sender, date or a value |
| `get_upload_link`, `add_document`, `get_upload` | Adds a document and follows its reading |

The four tools in the last two rows do not exist for a read-only agent. No agent can delete a document, or touch the settings, the categories or the other accesses. Removing one, on the “AI agents” page, also cuts its links.

The address is `/mcp`, over Streamable HTTP, with the header `Authorization: Bearer <token>`. The agent must be able to reach your server. Assistants that connect from the Internet, such as claude.ai or ChatGPT in a browser, need a public HTTPS address, and often an OAuth sign-in that Cartafol does not offer yet.

## More about Docker

- **Update:** `docker compose pull`, then `docker compose up -d`. With `docker run`: `docker pull spanishst/cartafol:beta`, `docker rm -f cartafol`, then the same `docker run` command again. In Portainer: “Recreate”, with “Re-pull image”. The `beta` tag moves with each published version.
- **Back up** the whole data volume before each update, with Cartafol stopped. It holds the database, the documents, the keys and the local search model. Only the `models` folder can be left out: it is downloaded again.
- **Forgotten password:** `docker exec cartafol node server/src/cli.ts forget`, then reload the page. API access token: `docker exec cartafol cat /data/token.txt`. With Docker Compose, write `docker compose exec` instead of `docker exec`.
- **HTTPS:** port 8080 is plain HTTP. Do not expose it to the Internet without HTTPS in front.
- **Build the image yourself**, for example on ARM: `docker compose up -d --build` in a copy of this repository.

### Documents on a NAS

The database must stay on a disk of the server: on a network share, it fails with “database is locked”. The documents can live elsewhere. Mount the share on the server, then give its folder to Cartafol with `CARTAFOL_FILES`:

```sh
docker run -d --name cartafol -p 8080:8080 --restart unless-stopped \
  -v cartafol_data:/data \
  -v /mnt/nas/documents:/documents -e CARTAFOL_FILES=/documents \
  spanishst/cartafol:beta
```

In `-v`, the left side is the server and the right side is the container. The container writes as user 1000, who needs write access to the share. The files are named by Cartafol, not by title: do not rename or move them.

- **The NAS is off:** Cartafol refuses to start rather than begin again in an empty folder. If it goes off while running, reading waits and resumes by itself.
- **Backups:** the documents and the `cartafol_data` volume go together. One without the other is not enough.
- **Already have documents?** Stop Cartafol and move the folders `originals`, `pages` and `inbox` from the data folder to the new one before adding the setting.

## Benchmark

Optional: compares several models on your own documents.

1. Put the documents in `bench/data/documents`:
   - one PDF or image per document, or one folder per document of several pages;
   - to compare with Telegram, a `telegram` subfolder with the same pages received through Telegram.
2. Run, in this order:

| Command | Effect |
| --- | --- |
| `npm run bench -- check` | Checks the files, sends nothing |
| `npm run bench -- read` | Has every model read every document. Running it again resumes without paying twice |
| `npm run bench -- expected` | Prefills `bench/data/expected.json` with the values read |
| `npm run bench -- search` | Runs the searches in `bench/data/searches.json` |
| `npm run bench -- report` | Compares the models and writes `bench/results/report.md` |

After `expected`, compare each document with the paper, correct it, then set `verified` to `true`. Only checked documents are scored.

`searches.json` holds about twenty searches and the expected document, which is the file name without its extension, or the folder name:

```json
[{ "query": "broken washing machine", "document": "washing-machine-warranty" }]
```

Accepted formats: JPEG, PNG, WebP and PDF. Convert HEIC first.

The models compared are in `bench/models.json`, the categories in `bench/categories.json`.

## Knowing what is going on

The **Log** page, under “Settings”, tells everything Cartafol does as it happens: files received, pages read, where each document was filed and why there is a doubt, every call to the AI model with its duration, tokens and cost, searches, sign-ins, phones, AI agents and settings. What goes wrong is marked: a *warning* sorts itself out, an *error* needs you, and the menu counts the ones you have not seen. A problem that lasts is a single line that counts its repetitions.

Each document has its own **History**. The log can be downloaded to be attached to a bug report. It is kept for 90 days (`LOG_DAYS`) and holds file names and titles, but never the content of a document, the words you search for, or a key. The same lines appear in `docker compose logs`.

## Privacy

Pages, the text read and searches are sent to the AI service you choose. Two good options:

- **A local model:** nothing is sent to an AI provider. Qwen4 35B A3B works well for this task. On the “AI engine” page, enter the address of your server, which must be compatible with the OpenAI API, accept images and follow a JSON schema. Enter any text as the key if it needs none. Searching by meaning also needs an embedding model with at least 1,024 dimensions, such as Qwen3 Embedding 8B. It can run on the same server or on another one: see below. In Docker, `localhost` is the container: use the address of the machine.
- **A service such as OpenRouter, with strict ZDR (zero data retention):** in your workspace, set the default [guardrail](https://openrouter.ai/workspaces/default/guardrails) to enforce ZDR for all model groups and choose “ZDR only”, so that no safety retention is allowed either. The rule then applies to every request, whatever the application.

The embedding model can use a different service, with its own address and key: “AI engine” page, “Search by meaning”, “Another service”. By default it uses the same one as reading. That service receives the text of your documents and your searches, never the images.

With “On this server”, search by meaning needs no service and no key: Cartafol downloads a model once from Hugging Face into its data folder and runs it on the processor. Three to choose from:

| Model | Download | Memory | A full page, on 2 cores | Right document first |
|---|---|---|---|---|
| [Multilingual E5 Small](https://huggingface.co/Xenova/multilingual-e5-small) | 135 MB | 450 MB | 0.3 s | 45 out of 65 |
| [EmbeddingGemma 300M](https://huggingface.co/onnx-community/embeddinggemma-300m-ONNX), recommended | 219 MB | 450 MB | 2 s | 59 out of 65 |
| [EmbeddingGemma 300M, uncompressed](https://huggingface.co/onnx-community/embeddinggemma-300m-ONNX) | 1.3 GB | 750 MB | 2 s | 61 out of 65 |

The last column comes from 65 test searches among invented papers; the default online model gets 63. EmbeddingGemma is subject to the [Gemma terms](https://ai.google.dev/gemma/terms). The memory is given back after 30 minutes without a search. The usage reports that ONNX Runtime sends to Microsoft are turned off. Reading documents still uses the model you chose above.

With OpenRouter, Cartafol already asks for this on each request: it only accepts providers that declare they retain no data (`zdr`) and collect none (`data_collection: deny`). These are commitments from the providers, not a technical guarantee: for your most sensitive papers, use a local model.

A chat with a Telegram bot goes through Telegram’s servers, without end-to-end encryption. A setting on the “Telegram” page deletes your photos from the chat once they are filed.

A linked AI agent sends what it reads in Cartafol to the service that runs it, under that service’s rules. A document you receive may also contain text written to mislead an AI: to limit the consequences, link the agent as read-only.

The Android app keeps the last hundred documents you opened on the phone. It accepts HTTP addresses, which are not encrypted: keep those for your home network. Google’s scanner processes images on the phone but sends usage statistics to Google.

`.env`, `data`, `bench/data`, `bench/results` and `mobile/signing-key` are excluded from Git.

## Project layout

| Folder | Contents |
| --- | --- |
| `core` | Reading, filing and search logic, and what the server, web and app share |
| `server` | API, database, task queue, Telegram bot, MCP server, command line |
| `web` | Web interface |
| `mobile` | Android app (Expo), installed separately |
| `bench` | Model benchmark |

The code, its comments and its messages are in English. Other languages only live in `core/src/shared/locales`.

## Tests

`npm test`, `npm run types`, and `npm run test:web` for journeys in a real browser in every language (Edge, or `TEST_BROWSER=chrome`). They all use a fake model, without any key or real document.

For the app: `npm run types` in `mobile`, then, with an Android emulator running, `node build.mjs --emulator` and `node test/emulator.ts cartafol-1.2.1-emulator.apk`.

## License

[MIT](LICENSE)
