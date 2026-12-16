# 🐟 Fish Identifier

Upload a photo of a fish and get its name, scientific name, origin, habitat, size, diet,
edibility and a fun fact, in up to 5 languages (English, Tamil, Hindi, Malayalam, Telugu,
Kannada, Bengali, Marathi, Spanish, French, Arabic, Chinese, Japanese).

## Features

- 📷 **Take photo**: live camera with a shutter button and front/back flip. It falls back to
  the phone's camera app where live camera isn't available.
- 🖼️ **Upload photo**: pick from the gallery or files, or drag and drop on desktop. Big photos are
  shrunk in the browser first, so uploads are fast and stay under the 4 MB upload limit.
- 🌐 Results in up to 5 languages, one tab each
- 🔊 **Listen**: reads the result aloud in the selected language
- 🕘 **History**: your last 20 identifications are saved in this browser. Tap one to reopen it.
- 📱 Mobile-first layout with large touch targets and a full-screen camera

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

**Camera on a phone:** browsers allow the live camera only on `https://` or `localhost`.
If you open the app from your phone at `http://<your-computer-ip>:3000`, the **Take photo**
button opens the phone's normal camera app instead, which still works. For the live camera,
deploy the app (it gets https), or use a tunnel such as `npx localtunnel --port 3000`.

**Listen** uses the voices installed on your device. If a language is silent, add that
language's voice in your phone or computer's text-to-speech settings.

Use `npm run dev` to restart the server automatically when you edit `server.js`.

## Deploy to Vercel (free)

No config file is needed: Vercel detects the Express app in `server.js` and serves `public/` from its CDN.

1. Sign in at https://vercel.com with your GitHub account.
2. Click **Add New… → Project** and **Import** the `fish-identifier` repository.
3. Before clicking Deploy, open **Environment Variables** and add
   `ANTHROPIC_API_KEY` = your key.
4. Click **Deploy**. In about a minute you get a URL like `https://fish-identifier-xyz.vercel.app`.

Every push to `main` redeploys automatically. Because the site is `https://`, the live
**Take photo** camera works on phones.

If you change the key later, update it in Project → Settings → Environment Variables, then redeploy.

## How it works

```
Browser (public/)  ──photo + languages──▶  server.js  ──image + prompt──▶  Claude API
       ▲                                       │
       └───────────── JSON result ◀────────────┘
```

1. `public/app.js` sends the photo and chosen languages to `POST /api/identify`.
2. `server.js` checks the file (JPEG/PNG/WEBP/GIF, max 4 MB) and the languages, then sends the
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

- Sync history across devices (database + login)
- Install it on your home screen as an app (PWA manifest + service worker)
