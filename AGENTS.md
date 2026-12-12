# AGENTS.md — PiStack Apify Actor Build Rules

- Runtime: Node 22 (`PATH="/usr/local/bin:$PATH"`). Base Docker image: `apify/actor-node:22`.
- Keep peak memory strictly under 256 MB (pure HTTP, NO Playwright/Puppeteer/Chromium).
- `.actor/actor.json` MUST use `"name": "google-play-intel-scraper"` and `"title": "Google Play Store Metadata & Reviews Scraper"` (≤ 63 chars).
- Billing: Use Apify Pay-Per-Event (`PAY_PER_EVENT`). Do NOT call `Actor.charge` for `actor-start` or `apify-actor-start` (Apify charges `apify-actor-start` automatically). ONLY call `Actor.charge({ eventName: 'item-extracted', count })` for emitted dataset items, strictly respecting `eventChargeLimitReached`.
- Validate all `.actor/*.json` schemas and run `npm test`, `npm run build`, `npm run smoke`, and a local `docker build` + container run check before finishing.
- Do NOT run `git push` or `apify push` — leave clean committed or local changes for the coordinator to review and deploy.
