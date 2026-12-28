[Documentation](README.md) · [Français](../fr/telegram.md)

# Telegram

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
