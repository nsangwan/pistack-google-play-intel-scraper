# PiStack Google Play Store Metadata & Reviews Scraper (`google-play-intel-scraper`)

## 1. Goal & Value Proposition
Build a fast, zero-proxy, zero-CAPTCHA Apify Pay-Per-Event (PPE) Actor in TypeScript (Node 22, 256 MB RAM) that extracts normalized **Google Play Store app metadata**, **search results**, **developer app catalogs**, and **paginated user reviews** across countries and languages.

- **Slug (`actor.json` `name`):** `google-play-intel-scraper`
- **Title (`actor.json` `title`, ≤ 63 chars):** `Google Play Store Metadata & Reviews Scraper` (44 chars)
- **Pricing (PPE):**
  - Default start event (automatic by Apify platform — do NOT call `Actor.charge` for start): `apify-actor-start` (`$0.001`)
  - Primary custom event (charged by Actor code): `item-extracted` (`$0.0006` = `$0.60 / 1,000` items; Store discounts down to `$0.42/1k`)

## 2. Modes & Data Sources
Use pure HTTP against Google Play public endpoints (either via the well-maintained `google-play-scraper` npm library v10+ OR direct Google Play HTTP/batchexecute endpoints — prefer `google-play-scraper` if it installs cleanly on Node 22 and passes live smoke tests against `com.spotify.music` & `com.whatsapp`, with a clean fallback/adapter wrapper and retry/backoff logic).

Supported `mode` values:
1. **`app_details`**: Fetch rich app metadata for given `appIds` (e.g. `["com.spotify.music", "com.duolingo"]`) or Play Store URLs (`https://play.google.com/store/apps/details?id=...`).
2. **`search`**: Search Google Play by `searchTerms` (e.g. `["habit tracker", "ai notes"]`), returning normalized app cards (optionally enriched with full details when `enrichDetails: true`).
3. **`reviews`**: Fetch paginated user reviews for `appIds` / URLs, with filtering by `reviewSort` (`newest`, `most_relevant`, `rating`), `minRating` (1–5), `maxRating` (1–5), `sinceDate` (ISO string), and `maxItems`.
4. **`developer`**: Fetch all public apps published by `developerIds` (developer name or numeric dev ID).

## 3. Input Schema (`.actor/input_schema.json`)
- `mode`: enum `["app_details", "search", "reviews", "developer"]`, default `"app_details"`
- `appIds`: string array (accepts bare package IDs like `com.spotify.music` OR full Play Store URLs, automatically extracting `?id=`), default `["com.spotify.music"]`
- `searchTerms`: string array, default `[]`
- `developerIds`: string array, default `[]`
- `country`: 2-letter lowercase ISO country code, default `"us"`
- `language`: 2-letter lowercase ISO language code, default `"en"`
- `maxItems`: integer (1–50000), default `100`
- `reviewSort`: enum `["newest", "most_relevant", "rating"]`, default `"newest"`
- `minRating`: integer 1–5, default `1`
- `maxRating`: integer 1–5, default `5`
- `sinceDate`: optional ISO date string (`YYYY-MM-DD`) to stop review pagination early
- `enrichDetails`: boolean, default `false` (when `mode === "search"`, fetch full app details for each result)
- `concurrency`: integer 1–10, default `4`

## 4. Normalized Dataset Output Schema
Every dataset record has `recordType: "app" | "review"` and a deterministic `id` for deduplication:
- **App record (`recordType: "app"`):**
  `id`, `recordType`, `appId`, `url`, `title`, `summary`, `description`, `developer`, `developerId`, `developerEmail`, `developerWebsite`, `privacyPolicy`, `genre`, `genreId`, `score`, `ratingsCount`, `reviewsCount`, `installs`, `minInstalls`, `free`, `price`, `currency`, `offersIAP`, `inAppProductPrice`, `androidVersion`, `contentRating`, `released`, `updated`, `version`, `recentChanges`, `icon`, `screenshots`, `country`, `language`, `scrapedAt`
- **Review record (`recordType: "review"`):**
  `id`, `recordType`, `appId`, `reviewId`, `userName`, `score`, `text`, `thumbsUp`, `reviewVersion`, `at`, `replyText`, `replyDate`, `url`, `country`, `language`, `scrapedAt`

## 5. Pay-Per-Event Charging & Spending Limit Compliance
- Never charge `apify-actor-start` in code (Apify charges it automatically).
- Before/while pushing items, charge `Actor.charge({ eventName: 'item-extracted', count })` in small batches or per item, and ONLY push items that fit within the user's spending budget (`chargeResult.eventChargeLimitReached`).
- Write a `SUMMARY` JSON object to the default Key-Value Store containing `{ mode, country, language, appsExtracted, reviewsExtracted, duplicatesSkipped, errors, chargeLimitReached, durationMs }`.

## 6. Verification Requirements
- `npm test` (Vitest): comprehensive unit tests (URL/package-ID normalization, rating/date filtering, deduplication, PPE budget cutoff, retry/backoff, malformed inputs).
- `npm run build`: clean TypeScript compile on Node 22 (`tsc`).
- `npm run smoke`: live network smoke test verifying `app_details` (`com.spotify.music`), `search` (`"notion"`), and `reviews` (`com.spotify.music`, 10 reviews) return real non-empty normalized records.
- `Dockerfile` based on `apify/actor-node:22`; build and verify container runs cleanly (`npm start`).
- Store-ready `README.md` with clear pricing table (`$0.60/1k` vs `$1–$3/1k` competitors), input/output JSON examples, and Apify MCP server usage snippet.
