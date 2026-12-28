[Documentation](README.md) · [Français](../fr/usage.md)

# Using Cartafol

## Sending documents

Images added together are read in the order of their names, and the AI splits them into documents. Each PDF is read on its own.

When a photo shows a sheet lying on a table, the AI also gives its four corners, and the server crops and straightens it. If the result is wrong, the document page has a button to restore the whole photo. The original file is always kept.

Without a key, uploads are kept and read as soon as you enter one.

## Spaces

A space keeps some documents apart, for example personal and work ones. Everything starts in a single space, “Default”, and nothing mentions it.

Create a second one on the “Spaces” page of the web interface. From then on:

- **When sending:** the Android app, the browser and the Telegram bot ask which space to use. The app and the bot suggest the last one you chose.
- **When searching:** all spaces by default, or only the ones you pick.
- **Afterwards:** a document can move to another space. Deleting a space moves its documents to the one you choose.

Categories are shared by all spaces. Spaces are for sorting, not for access control: every linked phone, Telegram account and AI agent sees all of them.

## Languages

- **Interface:** each browser, phone and Telegram account has its own language. It follows the device until you choose another one: “Account” page on the web, “Settings” in the app, `/language` in Telegram.
- **Records:** titles and descriptions are written by the AI in a single language, shared by everyone. Cartafol asks for it right after the first password. Change it later on the “AI engine” page, or with `CARTAFOL_LANGUAGE` in `.env`, in which case the question is not asked. The starting categories and space follow, unless you have edited them.

## Dark mode

The web interface and the app follow the device. To choose light or dark yourself: “Account” page on the web, “Settings” in the app. The choice applies to that browser or phone only. Documents keep their real colours.

## Knowing what is going on

The **Log** page, under “Settings”, tells everything Cartafol does as it happens: files received, pages read, where each document was filed and why there is a doubt, every call to the AI model with its duration, tokens and cost, searches, sign-ins, phones, AI agents and settings. What goes wrong is marked: a *warning* sorts itself out, an *error* needs you, and the menu counts the ones you have not seen. A problem that lasts is a single line that counts its repetitions.

Each document has its own **History**. The log can be downloaded to be attached to a bug report. It is kept for 90 days (`LOG_DAYS`) and holds file names and titles, but never the content of a document, the words you search for, or a key. The same lines appear in `docker compose logs`, always in English.

## Command line

In a copy of the repository, with the server running:

| Command | Effect |
| --- | --- |
| `npm run cli send photo1.jpg photo2.jpg` | Sends the files together |
| `npm run cli search washing machine` | Searches by words and by meaning |
| `npm run cli -- send contract.pdf --space=Work` | Sends to a space. Also works with `search` |
| `npm run cli show 3` | Shows document 3: its text and the fields read |
