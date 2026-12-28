<img src="web/public/icon.svg" width="96" alt="">

# Cartafol

**Shoot and forget.** Take a photo of a paper, and you are done. [Documentation](docs/en/README.md) · [Documentation en français](docs/fr/README.md)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/cartafol-en-dark.webp">
  <img src="docs/images/cartafol-en-light.webp" alt="Cartafol in a browser, with the documents shown as a grid, and the Android app">
</picture>

Cartafol is a self-hosted home for your personal documents. An AI model reads each page, gives the document a title, finds the sender, dates and amounts, files it and makes it searchable. You have nothing to name, tag or fill in.

- **Shoot:** one page or a whole pile, with the Android app or in a Telegram chat. The AI works out where each document starts and ends. You can also drop files in the browser.
- **Forget:** without a network, the app keeps the pages and sends them later. Cartafol only asks you something when it has a doubt, such as a date that is hard to read.
- **Find:** search with your own words. “Broken washing machine” can bring up the warranty, even if the paper never says “broken”.
- **Ask:** Claude, OpenClaw, Hermes or another [AI agent](docs/en/ai-agents.md) can search, read, file and add documents for you.

“Cartafol” means “folder” in Galician. Everything is available in English, French, Spanish, Galician, Italian and German.

<a href="https://buymeacoffee.com/spanishst"><img src="https://cdn.buymeacoffee.com/buttons/v2/default-yellow.png" height="45" alt="Buy me a coffee"></a>

## Everything from Telegram, wherever you are

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/telegram-en-dark.webp">
  <img src="docs/images/telegram-en-light.webp" alt="Three Telegram chats with Cartafol: a photographed bill filed by itself, a question about a date that is hard to read, and a search that finds a warranty">
</picture>

Send a photo, and the document is filed. Ask for it in your own words, and the PDF comes back.

- **No VPN, no Tailscale, no port to open.** Your server calls Telegram, never the other way round: the bot works from anywhere, even if Cartafol is only reachable at home.
- **Nothing to install.** Anyone at home who already has Telegram can use it.
- **Only for you.** The bot ignores every account you have not linked.

Create the bot with @BotFather, paste its token in Cartafol, scan a code: see [Telegram](docs/en/telegram.md). The messages go through Telegram’s servers, without end-to-end encryption: for your most sensitive papers, use the browser or the Android app.

## A document memory for your AI assistants

Cartafol is an [MCP](https://modelcontextprotocol.io) server. Link Claude, Codex, Cursor, [OpenClaw](https://openclaw.ai) or [Hermes](https://hermes-agent.nousresearch.com), and your assistant can look things up in your papers instead of asking you:

> **You:** The washing machine is leaking. Is it still covered?
>
> **Your assistant:** Yes, until 3 September 2028. The warranty from Verdier Stores covers parts and labour for 24 months, certificate 40-218. Here is the PDF.

- **It finds** documents by meaning, reads the text and the values, and gives you the PDF.
- **It files** too, if you allow it: adding a document, correcting a date, changing a category.
- **You stay in control.** Each assistant has its own access, read-only if you prefer, which you can remove at any time. None of them can delete a document.

The “AI agents” page prepares the text to paste into each application: see [AI agents](docs/en/ai-agents.md). What an assistant reads is sent to the AI service that runs it.

## Install with Docker

One command, nothing to prepare:

```sh
docker run -d --name cartafol -p 8080:8080 -v cartafol_data:/data --restart unless-stopped spanishst/cartafol:latest
```

1. Open http://server-address:8080 (or http://localhost:8080 on the same machine) and choose a password. **Whoever opens the page first chooses it**, so do it right away. Then pick the filing language: categories, starting space, titles.
2. In the menu, open “Settings”, then “AI engine”. Paste an [OpenRouter](https://openrouter.ai/settings/keys) key, then “Save and test”.
3. Drop a photo or a PDF anywhere on the page.

<details>
<summary>With Docker Compose</summary>

Put this in a `compose.yaml` file, then run `docker compose up -d`.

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

</details>

Documents on a NAS, updates, backups, or an installation without Docker: see [Installation](docs/en/installation.md).

## How is it different from Paperless-ngx?

[Paperless-ngx](https://github.com/paperless-ngx/paperless-ngx) is a complete archive that you shape to your needs, with tags, correspondents, document types, custom fields and workflows. Cartafol makes the opposite choice: as few decisions as possible.

| | Paperless-ngx | Cartafol |
| --- | --- | --- |
| Best for | Building and fine-tuning an archive | Getting rid of the pile of paper |
| Filing | Your tags, types and rules | A few categories, chosen by the AI |
| Reading | OCR on your server | A vision model, online or on your machine |
| Your part | Set it up, then check and refine | Take the photo, settle the rare doubt |

The price of this simplicity: by default your pages are sent to an online model, each one costs a little, and there are far fewer settings. A [local model](docs/en/ai-engine.md#a-model-on-your-own-machine) avoids the first two, if your machine can run it. If you like to organise things your way, choose Paperless-ngx.

## Privacy

Cartafol runs on your server and keeps your documents there. To be read, the pages are sent to the AI service you choose:

- **With an online service** such as OpenRouter, what is kept depends on the service and on your account. Cartafol blocks nothing: on OpenRouter, set your [guardrails](https://openrouter.ai/workspaces/default/guardrails) to accept only providers that keep no data.
- **With a local model,** nothing is sent to an AI provider.
- **Search by meaning** can be computed on your server, whatever the model that reads.

Telegram, AI agents and the Android app have their own limits: see [Privacy](docs/en/privacy.md).

## Documentation

In [English](docs/en/README.md) and in [French](docs/fr/README.md).

| Page | What you will find |
| --- | --- |
| [Installation](docs/en/installation.md) | Docker, documents on a NAS, updates, backups, forgotten password |
| [Using Cartafol](docs/en/usage.md) | Sending, spaces, languages, dark mode, log, command line |
| [AI engine](docs/en/ai-engine.md) | OpenRouter or a local model, search by meaning on your server |
| [Privacy](docs/en/privacy.md) | What leaves your server, and how to limit it |
| [Android app](docs/en/android.md) | Installing the app and linking a phone |
| [Telegram](docs/en/telegram.md) | Creating the bot and what it can do |
| [AI agents (MCP)](docs/en/ai-agents.md) | Linking Claude, Codex, Cursor, OpenClaw or Hermes |
| [Development](docs/en/development.md) | Project layout, tests, building the APK, adding a language, comparing models |

## License

[MIT](LICENSE)
