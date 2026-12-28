[Documentation](README.md) · [English](../en/ai-agents.md)

# Agents IA (MCP)

Cartafol est un serveur [MCP](https://modelcontextprotocol.io) : il devient la mémoire documentaire d'assistants comme Claude Code, Claude Desktop, Codex, Cursor, OpenClaw ou Hermes.

1. Ouvrir Cartafol par l'adresse que l'agent utilisera, page « Agents IA ». Donner un nom à l'agent, choisir s'il peut modifier, puis créer l'accès.
2. Choisir votre application et copier le texte affiché : une commande ou un morceau de configuration. Il contient le jeton et n'est montré qu'une fois.
3. Demander, par exemple : « retrouve la garantie du lave-linge », « range cette facture dans Logement », « ajoute ce PDF à Cartafol ».

| Outil | Effet |
| --- | --- |
| `search_documents`, `list_documents` | Cherche par mots et par sens ; liste par domaine, période ou état |
| `get_document`, `view_page` | Lit le texte et les valeurs relevées ; montre l'image d'une page |
| `get_pdf_link` | Donne un lien vers le PDF, valable 15 minutes, sans mot de passe |
| `list_categories` | Liste les domaines et les espaces |
| `update_document` | Change le domaine, l'espace, le titre, l'émetteur, la date ou une valeur |
| `get_upload_link`, `add_document`, `get_upload` | Ajoute un document et suit sa lecture |

Les quatre outils des deux dernières lignes n'existent pas pour un agent en lecture seule. Aucun agent ne peut supprimer un document, ni toucher aux réglages, aux domaines ou aux autres accès. En retirer un, page « Agents IA », coupe aussi ses liens.

Un assistant qui agit tout seul, comme OpenClaw ou Hermes, lit aussi ce que des inconnus vous envoient. Commencer par un accès en lecture seule : un document écrit pour tromper une IA ne pourra alors rien changer dans Cartafol.

L'adresse est `/mcp`, en Streamable HTTP, avec l'en-tête `Authorization: Bearer <jeton>`. L'agent doit pouvoir joindre votre serveur. Les assistants qui se connectent depuis Internet, comme claude.ai ou ChatGPT dans un navigateur, demandent une adresse HTTPS publique, et souvent une connexion OAuth que Cartafol ne propose pas encore.
