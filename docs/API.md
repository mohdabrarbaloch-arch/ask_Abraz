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
| `buildPrompt({ userQuery, messages, urlContext })` | Builds the Gemini prompt with recent history and optional page context. |
| `exportChatMarkdown(messages, title)` | Returns a Markdown transcript of the conversation. |
| `formatTime(iso)` | Formats an ISO timestamp as a short local time. |

## External services

### Gemini

`POST https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent`

Called through `@google/generative-ai`. Model defaults to `gemini-2.5-flash` (`VITE_MODEL` overrides).

### Web Reader proxy

`GET https://api.allorigins.win/raw?url={encodedUrl}`

Used to fetch page HTML client-side (CORS). The HTML is parsed with `DOMParser` and reduced to text.

### Firebase

- **Auth:** `signInWithPopup(auth, googleProvider)`
- **Firestore:** `users/{uid}/chats/{chatId}` with `{ title, messages, createdAt, updatedAt }`
