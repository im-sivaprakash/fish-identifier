# 🐟 Fish Identifier

Upload a photo of a fish and get its name, scientific name, origin, habitat, size, diet,
edibility and a fun fact, in up to 5 languages (English, Tamil, Hindi, Malayalam, Telugu,
Kannada, Bengali, Marathi, Spanish, French, Arabic, Chinese, Japanese).

Built with Node.js + Express on the server, plain HTML/CSS/JS in the browser, and Claude's vision
model (`claude-opus-5-5`) for identification.

## Setup

Requires Node.js 18 or newer.

```bash
npm install
cp .env.example .env      # then edit .env and paste your API key
npm start                 # open http://localhost:3000
```

Get an API key at https://console.anthropic.com (Settings → API Keys).
Use `npm run dev` to restart the server automatically when you edit `server.js`.

## How it works

```
Browser (public/)  ──photo + languages──▶  server.js  ──image + prompt──▶  Claude API
       ▲                                       │
       └───────────── JSON result ◀────────────┘
```

1. `public/app.js` sends the photo and chosen languages to `POST /api/identify`.
2. `server.js` checks the file (JPEG/PNG/WEBP/GIF, max 5 MB) and the languages, then sends the
   image to Claude with a system prompt describing what an expert identification should include.
3. **Structured output**: the request includes a Zod schema (`FishResult` in `server.js`), so
   Claude must answer with JSON in exactly that shape. There's no fragile text parsing.
4. The browser shows a summary (scientific name, confidence, look-alike species) and one tab per language.

The API key is read only on the server, from `.env`. It is never sent to the browser.

## Customizing

- **Languages:** edit `SUPPORTED_LANGUAGES` in `server.js` and `DEFAULT_LANGUAGES` in `public/app.js`.
- **Extra fields** (e.g. price, best cooking method): add a field to `LanguageResult` in
  `server.js` and to `FIELD_LABELS` in `public/app.js`.
- **Speed vs. accuracy:** `effort: "medium"` in `server.js`. Use `"low"` for faster, cheaper
  answers or `"high"` for harder identifications.

## Notes

- Each identification is one paid API call. Cost depends on the image size and how many languages you choose.
- Server-side refusal fallback is enabled (`fallbacks: "default"`). If a safety check wrongly
  declines a photo, the API retries automatically on another model.
- AI identification can be wrong, especially for blurry photos or look-alike species. The app
  shows a confidence level. Don't rely on it to decide whether a fish is safe to eat.

## Ideas for next steps

- Save a history of identified fish (SQLite or localStorage)
- Deploy it (Render, Railway, Fly.io) so it works from your phone
- Add a "Listen" button that reads results aloud in each language (browser Speech Synthesis API)
