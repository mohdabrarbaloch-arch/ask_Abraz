# Ask ABraz 🧠 — Har Maslay Ka Hal

A Gemini-style AI assistant for Pakistani students and youth, speaking Roman Urdu + English.
**Bring your own API key (BYOK)** — pick Gemini, OpenRouter, Groq, OpenAI, Mistral, DeepSeek or any OpenAI-compatible endpoint. Your key stays in your browser.

**Live:** https://ask-abraz.vercel.app

## Features

- **Gemini-style UI** — collapsible sidebar, centered chat column, rounded composer, light/dark themes, mobile-first.
- **BYOK multi-provider** — Settings ⚙️ → choose provider, paste key, pick model (or fetch the live model list from the provider). Key saved in `localStorage` only; requests go straight from your browser to the provider.
- **Chat history** — Google sign-in + Firestore sync, or local storage for guests. Search, open, delete chats.
- **Voice input** (Web Speech API) and **text-to-speech**.
- **Markdown rendering** — safe subset, all HTML escaped (XSS-safe).
- **Export chat** as Markdown.

## Quick start

```bash
npm install
cp .env.example .env
npm run dev
```

Open the app, click **⚙️ Settings**, pick a provider and paste your API key. That's it.

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Vite dev server |
| `npm run build` | Production build to `dist/` |
| `npm run preview` | Preview the build |
| `npm test` | Run unit tests (Node test runner) |

## Providers

| Provider | Key from | Notes |
|---|---|---|
| Google Gemini | aistudio.google.com/apikey | Free tier available |
| OpenRouter | openrouter.ai/keys | 100+ models, one key |
| Groq | console.groq.com/keys | Very fast, free tier |
| OpenAI | platform.openai.com/api-keys | GPT models |
| Mistral | console.mistral.ai/api-keys | Mistral models |
| DeepSeek | platform.deepseek.com/api_keys | DeepSeek models |
| Custom | your endpoint | Any OpenAI-compatible base URL |

## Google sign-in setup

Google sign-in uses Firebase Auth. In the Firebase Console (project `ask-abraz`):

1. **Authentication → Sign-in method → Google** must be **Enabled**.
2. **Authentication → Settings → Authorized domains** must list the exact hostname you open the app on — e.g. `ask-abraz.vercel.app`. Vercel **preview** URLs (`ask-abraz-*.vercel.app`) and `www.` hostnames are different hostnames and must be added separately if you use them.
3. In Google Cloud Console → APIs & Services → Credentials → the Web OAuth client, the authorized redirect URI must include `https://ask-abraz.firebaseapp.com/__/auth/handler`.

If a hostname is missing, the app now shows the exact hostname in the error message.

## Security notes

- No API keys are hardcoded in source. The old `VITE_API_KEY` env path is gone — BYOK replaces it.
- All user/model text is HTML-escaped before rendering.
- Keys live in `localStorage`; on a shared device use **Clear key** in Settings.

## Docs

- [docs/SETUP.md](docs/SETUP.md)
- [docs/USAGE.md](docs/USAGE.md)
- [docs/API.md](docs/API.md)

## License
