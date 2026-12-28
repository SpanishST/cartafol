[Documentation](README.md) · [Français](../fr/ai-engine.md)

# AI engine

Cartafol needs a model that reads images. Everything is set on the “AI engine” page, under “Settings”. “Model for filing” is optional: it chooses the category, title and dates from the text that was read. Left empty, the same model does both.

## An online service

The simplest: paste an [OpenRouter](https://openrouter.ai/settings/keys) key, then “Save and test”. Another service compatible with the OpenAI API works too: change the service address. To limit what the service keeps, see [Privacy](privacy.md).

## A model on your own machine

Nothing is sent to an AI provider. Qwen4 35B A3B works well for this task. On the “AI engine” page, enter the address of your server, which must be compatible with the OpenAI API, accept images and follow a JSON schema. Enter any text as the key if it needs none. Searching by meaning also needs an embedding model with at least 1,024 dimensions, such as Qwen3 Embedding 8B. It can run on the same server or on another one: see below. In Docker, `localhost` is the container: use the address of the machine.

## Search by meaning

The embedding model can use a different service, with its own address and key: “AI engine” page, “Search by meaning”, “Another service”. By default it uses the same one as reading. That service receives the text of your documents and your searches, never the images.

With “On this server”, search by meaning needs no service and no key: Cartafol downloads a model once from Hugging Face into its data folder and runs it on the processor. Three to choose from:

| Model | Download | Memory | A full page, on 2 cores | Right document first |
|---|---|---|---|---|
| [Multilingual E5 Small](https://huggingface.co/Xenova/multilingual-e5-small) | 135 MB | 450 MB | 0.3 s | 45 out of 65 |
| [EmbeddingGemma 300M](https://huggingface.co/onnx-community/embeddinggemma-300m-ONNX), recommended | 219 MB | 450 MB | 2 s | 59 out of 65 |
| [EmbeddingGemma 300M, uncompressed](https://huggingface.co/onnx-community/embeddinggemma-300m-ONNX) | 1.3 GB | 750 MB | 2 s | 61 out of 65 |

The last column comes from 65 test searches among invented papers; the default online model gets 63. EmbeddingGemma is subject to the [Gemma terms](https://ai.google.dev/gemma/terms). The memory is given back after 30 minutes without a search. The usage reports that ONNX Runtime sends to Microsoft are turned off. Reading documents still uses the model you chose above.
