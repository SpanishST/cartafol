[Documentation](README.md) · [Français](../fr/ai-agents.md)

# AI agents (MCP)

Cartafol is an [MCP](https://modelcontextprotocol.io) server: it becomes the document memory of assistants such as Claude Code, Claude Desktop, Codex, Cursor, OpenClaw or Hermes.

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

An assistant that acts on its own, such as OpenClaw or Hermes, also reads what strangers send you. Start with a read-only access: a document written to mislead an AI can then change nothing in Cartafol.

The address is `/mcp`, over Streamable HTTP, with the header `Authorization: Bearer <token>`. The agent must be able to reach your server. Assistants that connect from the Internet, such as claude.ai or ChatGPT in a browser, need a public HTTPS address, and often an OAuth sign-in that Cartafol does not offer yet.
