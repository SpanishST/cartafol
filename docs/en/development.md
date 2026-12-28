[Documentation](README.md) · [Français](../fr/development.md)

# Development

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

For the app: `npm run types` in `mobile`, then, with an Android emulator running, `node build.mjs --emulator` and `node test/emulator.ts cartafol-<version>-emulator.apk`.

## Pictures of the README

`node web/test/showcase.ts` makes them again from the real web interface and the real app, with made-up papers. The Android emulator must be running, with the app installed: the data of the app is erased. `node web/test/showcase-telegram.ts` does the same for the Telegram chats, without the emulator: the messages are those of the real bot.

## Versions

The server, the web interface and the Android app share one number, such as `1.5.0`: the last figure changes for fixes, the middle one for new features, the first one when an update needs something from you. It appears at the bottom of the menu, in the settings of the app and in the first line of the log.

`npm version minor --no-git-tag-version` (or `patch`, `major`) changes it everywhere, including the version code Android needs. Each version is published under the tag `v1.5.0` on GitHub and `1.5.0` on Docker Hub, where `latest` follows it.

## Building the APK

You need JDK 17 and the Android SDK, with `JAVA_HOME` and `ANDROID_HOME` set.

```sh
cd mobile
npm install
node build.mjs
```

On Windows, if `ninja` complains about a path longer than 260 characters, replace `ninja.exe` in the SDK’s `cmake/3.22.1/bin` with version 1.12 or later.

The first build creates the signing key in `mobile/signing-key`. **Back up this folder.** Without the key, Android refuses updates and the app has to be uninstalled, which erases pages not sent yet.

To publish a new version, raise `version` and `android.versionCode` in `mobile/app.json`.

## Add a language

Each language is a single file in `core/src/shared/locales`: texts, plurals, number and date formats, starting categories, and what the AI needs to write in it. For Portuguese:

1. Copy `es.ts` to `pt.ts` and translate it. The keys are the English texts: leave them as they are.
2. Add `pt` to `LANGUAGES` in `core/src/shared/i18n.ts`, and to `core/src/shared/translations.ts`.
3. Run `npm run types` and `npm test`: they check placeholders, tags, plural forms and categories.

The language then appears in the web interface, the app, Telegram and the AI prompts. A partial translation works: missing texts are shown in English. `npm run languages` shows the progress of each language, and `npm run languages -- pt` lists what is missing. Regions such as `pt-BR` are supported. Right-to-left languages are not: the screens would need work first.

This documentation has one folder per language in `docs`, with the same file names. To translate it, copy `docs/en` to `docs/pt`, then add the language to [`docs/README.md`](../README.md).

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
