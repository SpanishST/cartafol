[Documentation](README.md) · [Français](../fr/privacy.md)

# Privacy

## The AI service

Pages, the text read and searches are sent to the AI service you choose. Two good options:

- **A local model:** nothing is sent to an AI provider. See [AI engine](ai-engine.md#a-model-on-your-own-machine).
- **A service such as OpenRouter, with strict ZDR (zero data retention):** in your workspace, set the default [guardrail](https://openrouter.ai/workspaces/default/guardrails) to enforce ZDR for all model groups and choose “ZDR only”, so that no safety retention is allowed either. The rule then applies to every request, whatever the application.

With OpenRouter, Cartafol already asks for this on each request: it only accepts providers that declare they retain no data (`zdr`) and collect none (`data_collection: deny`). These are commitments from the providers, not a technical guarantee: for your most sensitive papers, use a local model.

## Telegram

A chat with a Telegram bot goes through Telegram’s servers, without end-to-end encryption. A setting on the “Telegram” page deletes your photos from the chat once they are filed.

## AI agents

A linked AI agent sends what it reads in Cartafol to the service that runs it, under that service’s rules. A document you receive may also contain text written to mislead an AI: to limit the consequences, link the agent as read-only.

## Android app

The Android app keeps the last hundred documents you opened on the phone. It accepts HTTP addresses, which are not encrypted: keep those for your home network. Google’s scanner processes images on the phone but sends usage statistics to Google.

## In a copy of the repository

`.env`, `data`, `bench/data`, `bench/results` and `mobile/signing-key` are excluded from Git.
