# Setup

## Requirements

- Node.js 18 or newer
- A Google Gemini API key (from Google AI Studio)
- A Firebase project with Google sign-in enabled and Firestore in production mode

## Steps

1. `npm install`
2. `cp .env.example .env` (optional — API keys are entered in the app's Settings, BYOK)
3. `npm run dev` — opens on `http://localhost:5173`

## Firebase

`firebase-config.js` holds the public web config. Enable **Authentication → Google** and create a **Firestore** database. Recommended rules:

```
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /users/{uid}/chats/{chatId} {
      allow read, write: if request.auth != null && request.auth.uid == uid;
    }
  }
}
```

## Tests and build

```bash
npm test        # 38 unit tests
npm run build   # production build into dist/
```
