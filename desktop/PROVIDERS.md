# Providers

Every connection in this app is one endpoint, one model id and one key. The key
is stored by the operating system's credential store, never in a settings file,
and never leaves this computer except in a request to the endpoint you chose.

Two entry types are offered:

| Type | What it means | Needs a key |
| --- | --- | --- |
| **OpenAI-compatible** | Anything that speaks `/chat/completions` at a base URL you supply: a local server, a proxy, a hosted vendor | Usually, but a local server often accepts any string |
| **OpenRouter** | The hosted router; the base URL and the key format are fixed | Yes |

## Tested shapes

These are the shapes the settings screen is built around. Base URLs are
conventional defaults; edit them when your server differs.

| Provider | Type | Base URL | Model id examples | Reasoning effort |
| --- | --- | --- | --- | --- |
| Ollama | OpenAI-compatible | `http://127.0.0.1:11434/v1` | `qwen2.5-coder:32b`, `llama3.1:8b` | ignored |
| LM Studio | OpenAI-compatible | `http://127.0.0.1:1234/v1` | whatever the loaded model is called | ignored |
| llama.cpp server | OpenAI-compatible | `http://127.0.0.1:8080/v1` | as printed at start-up | ignored |
| OpenRouter | OpenRouter | fixed | `anthropic/claude-sonnet-4`, `openai/gpt-4.1-mini` | low, medium, high |
| OpenAI | OpenAI-compatible | `https://api.openai.com/v1` | `gpt-4.1`, `gpt-4.1-mini` | low, medium, high |
| Anthropic | OpenAI-compatible | `https://api.anthropic.com/v1` | `claude-sonnet-4-5` | low, medium, high |
| Groq | OpenAI-compatible | `https://api.groq.com/openai/v1` | `llama-3.3-70b-versatile` | ignored |

"Reasoning effort" is only sent when the provider accepts it; the rungs a
connection offers come from the provider's own list, and "Default effort" sends
no reasoning field at all. A model that rejects the field still works — the
request is retried without it and the result is remembered.

## Checks the app runs for you

- **Test** on a saved connection asks the endpoint for its model list. If the
  endpoint answers but does not list your model id, the entry stays usable and
  the ids it does list are offered as one-click replacements.
- **A failed turn** is described in plain words: rejected key, forbidden model,
  unknown model id, rate limit, context overflow, unreachable endpoint, bad host
  name, or a timeout. The provider's own message is kept underneath.
- **Limits.** Context window and output cap are editable per connection and
  default to the provider's own values. Setting them too high does not make a
  model accept more; it only changes what the app asks for.

## Notes per provider

**Local servers.** No key is checked locally, so any string works. If nothing is
listening the app says so rather than hanging. Model names must match exactly
what the server reports, including the tag (`:32b`).

**OpenRouter.** One key covers every model it routes. Model ids look like
`vendor/model`; the app's Test button lists them.

**Anthropic through its OpenAI-compatible endpoint.** Model ids and limits are
Anthropic's; streaming and tool calls work, but provider-specific features (for
example prompt caching) are not requested by this app.

**Anything else.** If it answers `GET /models` and `POST /chat/completions` with
streaming, it works. If it only speaks another dialect, it belongs behind a
translation proxy — the connection stays on the OpenAI-compatible shape.

## Where the data lives

| Item | Location |
| --- | --- |
| Saved connections (metadata only) | `%APPDATA%\TurboCode\connections` |
| Keys | The operating system's credential store, under `connection:<id>:<revision>` |
| Conversations | `%APPDATA%\TurboCode\sessions` |
| MCP servers | `%APPDATA%\TurboCode\mcp.json` |

Deleting a connection removes its stored key. Uninstalling the app leaves the
data directory in place; remove it by hand if you want the conversations gone.
