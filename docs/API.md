# API reference (internal modules)

Ask ABraz is a client-side app; there is no custom backend. These are the internal modules and the external services it calls.

## `utils.js`

| Function | Description |
|---|---|
| `escapeHtml(input)` | Escapes `& < > " '` for safe HTML insertion. |
| `renderMarkdown(text)` | Escapes input, then renders a safe Markdown subset (bold, italic, inline code, bullets, headings). |
| `normalizeUrl(raw)` | Adds `https://` if missing; returns `null` for invalid or non-http(s) URLs. |
| `extractReadableText(html, maxChars)` | Strips scripts/styles/nav and returns `{ title, text }`. |
| `titleFromMessages(messages, maxLen)` | Builds a chat title from the first user message. |
| `buildPrompt({ userQuery, messages, urlContext })` | Legacy Gemini prompt builder (kept for tests). |
| `exportChatMarkdown(messages, title)` | Returns a Markdown transcript of the conversation. |
| `formatTime(iso)` | Formats an ISO timestamp as a short local time. |

## `providers.js` — BYOK layer

| Function | Description |
|---|---|
| `PROVIDERS` | Registry: gemini, openrouter, groq, openai, mistral, deepseek, custom. |
| `getProvider(id)` | Provider config, falls back to Gemini. |
| `resolveSettings(settings)` | Resolves `{ provider, model, baseUrl }` with defaults. |
| `buildSystemPrompt({ urlContext })` | Ask ABraz persona + optional website context. |
| `toOpenAIMessages(...)` / `toGeminiContents(...)` | Convert chat history to provider message format. |
| `buildRequest({ settings, apiKey, userQuery, messages, urlContext })` | Returns `{ url, headers, body }` for the chosen provider. |
| `parseResponse(providerId, data)` | Extracts assistant text from the provider JSON. |
| `friendlyError(status, detail)` | Maps errors to Roman-Urdu messages. |
| `loadSettings(storage)` / `saveSettings(storage, settings)` | Read/write BYOK settings in `localStorage`. |
| `maskKey(key)` | Masks a key for display. |

## External services

### Google Gemini

`POST https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent?key={key}`

### OpenAI-compatible providers (OpenRouter, Groq, OpenAI, Mistral, DeepSeek, custom)

`POST {baseUrl}/chat/completions` with `Authorization: Bearer {key}`.

### Web Reader proxy

`GET https://api.allorigins.win/raw?url={encodedUrl}`

Used to fetch page HTML client-side (CORS). The HTML is reduced to text with `extractReadableText`.
