// Fish Identifier - Express server
// Receives an uploaded photo, asks Claude to identify the fish, and returns
// structured details in each language the user picked.

import "dotenv/config";
import express from "express";
import multer from "multer";
import { z } from "zod";
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";

const PORT = process.env.PORT || 3000;
const MODEL = "claude-opus-5-5";

// Languages the user can choose from (value sent to Claude = label shown in UI).
const SUPPORTED_LANGUAGES = [
  "English", "Tamil", "Hindi", "Malayalam", "Telugu", "Kannada", "Bengali",
  "Marathi", "Spanish", "French", "Arabic", "Chinese", "Japanese",
];
const MAX_LANGUAGES = 5;
const ALLOWED_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"];

// ---------- What we want Claude to return ----------
const LanguageResult = z.object({
  language: z.string(),
  common_name: z.string(),
  other_local_names: z.array(z.string()),
  origin: z.string().describe("Native region / countries where it originally comes from"),
  habitat: z.string().describe("Freshwater, saltwater or brackish, and typical environment"),
  size: z.string(),
  diet: z.string(),
  edible: z.string().describe("Whether it is eaten, and any cautions"),
  conservation_status: z.string(),
  fun_fact: z.string(),
});

const FishResult = z.object({
  is_fish: z.boolean().describe("false if the photo does not clearly show a fish"),
  confidence: z.enum(["high", "medium", "low"]),
  scientific_name: z.string(),
  family: z.string(),
  similar_species: z.array(z.string()).describe("Look-alikes it could be confused with"),
  note: z.string().describe("Short English note: why this ID, or what is unclear"),
  results: z.array(LanguageResult),
});

const SYSTEM_PROMPT = `You are an expert ichthyologist helping people identify fish from photos.
Identify the fish in the image as precisely as you can (species if possible, otherwise genus or family).
Be honest about uncertainty: set confidence to "low" when the image is blurry, partial, or the species has close look-alikes, and list those look-alikes in similar_species.
If the image does not show a fish, set is_fish to false, explain in note, and return an empty results array.
For each requested language, write every text field naturally in that language and script (not transliterated English). Use the commonly used local name of the fish in that language/region where one exists.
Keep each field brief: one or two sentences.`;

// ---------- App setup ----------
const client = new Anthropic(); // reads ANTHROPIC_API_KEY from .env / environment
const app = express();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 4 * 1024 * 1024 }, // 4 MB (Vercel caps request bodies at 4.5 MB)
  fileFilter: (_req, file, cb) => cb(null, ALLOWED_TYPES.includes(file.mimetype)),
});

// On Vercel the public/ files live on the CDN, not in this function, so send
// visitors of "/" to the CDN copy of the page.
if (process.env.VERCEL) {
  app.get("/", (_req, res) => res.redirect(302, "/index.html"));
}
app.use(express.static("public"));

app.get("/api/languages", (_req, res) => {
  res.json({ languages: SUPPORTED_LANGUAGES, max: MAX_LANGUAGES });
});

app.post("/api/identify", (req, res) => {
  upload.single("image")(req, res, async (uploadErr) => {
    if (uploadErr) {
      const msg = uploadErr.code === "LIMIT_FILE_SIZE" ? "Image is larger than 4 MB." : uploadErr.message;
      return res.status(400).json({ error: msg });
    }
    if (!req.file) {
      return res.status(400).json({ error: "Please upload a JPEG, PNG, WEBP or GIF image." });
    }

    // Languages arrive as a comma-separated list; keep only supported ones.
    const languages = String(req.body.languages || "English")
      .split(",")
      .map((l) => l.trim())
      .filter((l) => SUPPORTED_LANGUAGES.includes(l))
      .slice(0, MAX_LANGUAGES);
    if (languages.length === 0) languages.push("English");

    try {
      const response = await client.beta.messages.parse({
        model: MODEL,
        max_tokens: 16000,
        output_config: { effort: "medium", format: betaZodOutputFormat(FishResult) },
        // If a safety check ever declines, the API retries on a fallback model.
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
        system: SYSTEM_PROMPT,
        messages: [
          {
            role: "user",
            content: [
              {
                type: "image",
                source: {
                  type: "base64",
                  media_type: req.file.mimetype,
                  data: req.file.buffer.toString("base64"),
                },
              },
              {
                type: "text",
                text: `Identify this fish. Give the results in these languages, in this order: ${languages.join(", ")}.`,
              },
            ],
          },
        ],
      });

      if (response.stop_reason === "refusal") {
        return res.status(422).json({ error: "The AI declined to analyse this image. Try a different photo." });
      }
      if (response.stop_reason === "max_tokens" || !response.parsed_output) {
        return res.status(502).json({ error: "The AI response was incomplete. Please try again." });
      }

      res.json({ ...response.parsed_output, model: response.model });
    } catch (err) {
      console.error(err);
      if (err instanceof Anthropic.CredentialsError || err instanceof Anthropic.AuthenticationError) {
        return res.status(500).json({ error: "Server API key is missing or invalid. Check ANTHROPIC_API_KEY in .env." });
      } else if (err instanceof Anthropic.RateLimitError) {
        return res.status(429).json({ error: "Too many requests right now. Please wait a moment and retry." });
      } else if (err instanceof Anthropic.BadRequestError) {
        // Show the API's own reason (e.g. "Your credit balance is too low…").
        const reason = err.error?.error?.message || err.message;
        if (/credit balance/i.test(reason)) {
          return res.status(402).json({ error: "The app's Anthropic account is out of credits. Add credits in the Anthropic Console (Billing)." });
        }
        return res.status(400).json({ error: `The AI service rejected the request: ${reason}` });
      } else if (err instanceof Anthropic.APIError) {
        const reason = err.error?.error?.message || err.message;
        return res.status(502).json({ error: `AI service error (${err.status ?? "network"}): ${reason}` });
      }
      return res.status(500).json({ error: "Unexpected server error." });
    }
  });
});

// On Vercel, the platform runs the exported app (and serves public/ from its CDN).
// Locally, we start the server ourselves.
if (!process.env.VERCEL) {
  app.listen(PORT, () => {
    console.log(`Fish Identifier running at http://localhost:${PORT}`);
    if (!process.env.ANTHROPIC_API_KEY) {
      console.warn("Warning: ANTHROPIC_API_KEY is not set. Copy .env.example to .env and add your key.");
    }
  });
}

export default app;
