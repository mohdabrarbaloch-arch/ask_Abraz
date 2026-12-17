# Ask ABraz 🧠

**Har Maslay Ka Hal** — a Roman-Urdu AI assistant for Pakistani students and young builders. Ask it anything: coding, career, study, motivation. It answers in the language you actually think in, and it can read a website with you.

Built with **Vite**, the **Gemini API**, and **Firebase** (Google sign-in + Firestore chat history).

---

## What it does

- **Chat with streaming-style answers** in Roman Urdu + English, formatted as clean Markdown (headings, bullets, bold, inline code).
- **Web Reader** — paste any URL and ask questions about that page. The app fetches the page, strips the noise, and answers from its content.
- **Conversation history** — sign in with Google to sync chats to Firestore, or stay anonymous and keep your chat in local storage.
- **Voice input** (Web Speech API, `ur-PK`) and **text-to-speech** on every answer.
- **Copy / export** — copy any answer, or download the whole chat as a Markdown file.
- **Dark mode** that follows your system preference and remembers your choice.
- **Delete chats** from the sidebar, start a new chat any time.
- **Mobile-first** layout with a slide-in sidebar.

## Screenshots

> Add your own screenshots here once you take them — `docs/screenshots/chat.png`, `docs/screenshots/web-reader.png`.

## Live demo

https://ask-abraz.vercel.app

## Tech stack

| Layer | Choice |
|---|---|
| Build | Vite 5 |
| UI | Vanilla JS + CSS (no framework) |
| AI | Google Gemini (`@google/generative-ai`) |
| Auth | Firebase Auth (Google popup) |
| Database | Cloud Firestore (per-user `chats` subcollection) |
| Tests | Node's built-in test runner (`node --test`) |

## Project structure

```
ask_Abraz/
├── index.html            # App shell
├── script.js             # UI wiring, auth, Firestore, Gemini calls
├── utils.js              # Pure helpers (markdown, URL, prompt, export) — unit tested
├── style.css             # Base styles + themes
├── style-additions.css   # Enhancement styles
├── firebase-config.js    # Firebase init
├── tests/utils.test.mjs  # 18 unit tests
├── vercel.json           # Vercel build config
└── docs/                 # Setup, usage, API notes
```

## Setup locally

1. Install Node.js 18+.
2. Install dependencies:
   ```bash
   npm install
   ```
3. Copy the env file and add your Gemini key:
   ```bash
   cp .env.example .env
   # then edit .env and set VITE_API_KEY
   ```
4. Run the dev server:
   ```bash
   npm run dev
   ```

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Start Vite dev server |
| `npm run build` | Production build into `dist/` |
| `npm run preview` | Preview the production build |
| `npm test` | Run the unit tests (18 tests) |

## Deploying to Vercel

1. Push the repo to GitHub.
2. Import it in Vercel.
3. Add environment variables in **Project Settings → Environment Variables**:
   - `VITE_API_KEY` — your Gemini API key
   - `VITE_MODEL` — optional, defaults to `gemini-2.5-flash`
4. Deploy. `vercel.json` already sets the framework, build command and output directory.

## Security notes

- **No API key is hardcoded in the source.** The Gemini key comes from `VITE_API_KEY` only.
- Because this is a client-side app, the key is visible in the browser. **Restrict it** in Google AI Studio / Google Cloud Console to your domains (`localhost` and `ask-abraz.vercel.app`).
- All model output and user input is **HTML-escaped** before rendering; Markdown is rendered from a small safe subset.
- Firebase web config keys are public by design; lock down Firestore rules so each user can only read/write their own `users/{uid}/chats` documents.

## License

MIT
