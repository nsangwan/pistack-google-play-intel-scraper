# PiStack Google Play Store Metadata & Reviews Scraper

Collect public Google Play data by country and language. Look up Android apps, search by keyword, list a developer’s public apps, or collect reviews by rating and date. The Actor uses direct HTTP and runs with 256 MB of memory on Apify.

## Pricing

| Actor or event | Price |
| --- | ---: |
| PiStack app or review record | **$0.60 per 1,000** ($0.0006 each) |
| PiStack with eligible Apify Store discounts | From **$0.42 per 1,000** |
| PiStack run start | $0.001 per run, applied by Apify |
| Comparable Apify Store examples | $1.00–$3.00 per 1,000 |

The comparison uses two published starting prices. Data coverage, plan discounts and start fees can vary. [Google Play Scraper at $1.00 per 1,000](https://apify.com/kmscrape/google-play-reviews-scraper), [Google Play Reviews Scraper at $3.00 per 1,000](https://apify.com/rexreus/google-play-reviews-scraper)

Set a maximum run cost in Apify to cap spending. PiStack deduplicates within each run and charges one `item-extracted` event for each app or review written to the default dataset.

## Input

| Mode | Required source | Results |
| --- | --- | --- |
| `app_details` | `appIds` | Full app metadata, including ratings, installs, release information and developer contact details when available |
| `search` | `searchTerms` | App cards. Set `enrichDetails` to `true` for full metadata |
| `reviews` | `appIds` | Review text, rating, date, helpful votes, app version and developer reply when available |
| `developer` | `developerIds` | Public catalog cards for exact developer names or numeric profile IDs |

App references accept Android package IDs and full Google Play details URLs. Defaults are `app_details`, `["com.spotify.music"]`, country `us`, language `en`, and a run-wide maximum of 100 unique records. Set `maxItems` from 1 to 50,000 and `concurrency` from 1 to 10 (default 4). Google Play controls which apps and reviews are visible in each locale.

Review sort options are `newest` (default), `most_relevant`, and `rating`. The `minRating` and `maxRating` bounds are inclusive and default to 1 and 5. The optional `sinceDate` includes reviews from midnight UTC on that date.

### App metadata example

```json
{
  "mode": "app_details",
  "appIds": ["com.spotify.music", "https://play.google.com/store/apps/details?id=com.whatsapp"],
  "country": "us",
  "language": "en"
}
```

### Review example

```json
{
  "mode": "reviews",
  "appIds": ["com.spotify.music"],
  "country": "gb",
  "language": "en",
  "reviewSort": "newest",
  "minRating": 1,
  "maxRating": 3,
  "sinceDate": "2026-12-01",
  "maxItems": 50
}
```

For keyword search, use `{"mode":"search","searchTerms":["notion"],"enrichDetails":true}`. For developer catalogs, use `{"mode":"developer","developerIds":["Spotify AB","5700313618786177705"]}`.

## Output

The default dataset contains `app` or `review` rows. IDs include the market and language so you can match records across exports. Unavailable scalar fields are `null`, and missing screenshot lists are empty arrays. App release dates use the localized Play Store value. Review timestamps, app update timestamps and scrape timestamps use ISO 8601 UTC.

These examples show selected fields. The [dataset schema](.actor/dataset_schema.json) lists all fields.

```json
[
  {
    "recordType": "app",
    "id": "app:com.spotify.music:us:en",
    "appId": "com.spotify.music",
    "title": "Spotify: Music and Podcasts",
    "developer": "Spotify AB",
    "country": "us",
    "language": "en",
    "url": "https://play.google.com/store/apps/details?id=com.spotify.music&gl=us&hl=en",
    "scrapedAt": "2026-12-12T00:00:00.000Z"
  },
  {
    "recordType": "review",
    "id": "review:com.spotify.music:us:en:example-id",
    "appId": "com.spotify.music",
    "reviewId": "example-id",
    "score": 4,
    "text": "The latest update made downloads faster.",
    "at": "2026-12-11T11:28:00.000Z",
    "replyText": null,
    "country": "us",
    "language": "en",
    "url": "https://play.google.com/store/apps/details?id=com.spotify.music&gl=us&hl=en&reviewId=example-id",
    "scrapedAt": "2026-12-12T00:00:00.000Z"
  }
]
```

The default key-value store contains a `SUMMARY` record. Review the run log for details if `errors` is greater than zero.

```json
{
  "mode": "reviews",
  "country": "us",
  "language": "en",
  "appsExtracted": 0,
  "reviewsExtracted": 10,
  "duplicatesSkipped": 0,
  "errors": 0,
  "chargeLimitReached": false,
  "durationMs": 1200
}
```

## Use through the Apify MCP server

After publishing, replace `YOUR_APIFY_USERNAME` with the Actor owner's username. Add this remote MCP server to your client and authorize it with Apify when prompted. Then ask your client to run the scraper with one of the inputs above. [Apify MCP server setup](https://docs.apify.com/mcp)

```json
{
  "mcpServers": {
    "pistackGooglePlay": {
      "type": "http",
      "url": "https://mcp.apify.com?tools=YOUR_APIFY_USERNAME/google-play-intel-scraper"
    }
  }
}
```

## Local development and publishing

```bash
export PATH="/usr/local/bin:$PATH"
npm ci
npm test
npm run build
npm run smoke
apify validate-schema
docker build -t pistack-google-play-intel-scraper:local .
docker run --rm --memory=255m --memory-swap=255m pistack-google-play-intel-scraper:local
```

For a custom Docker run, mount an input file at `/usr/src/app/INPUT.json` and optionally mount a writable directory at `/usr/src/app/storage` to keep the dataset and summary. The smoke script uses live Google Play responses and no Apify account.

Configure Pay-Per-Event (`PAY_PER_EVENT`) in Apify Console under **Publishing → Monetization**. Set `item-extracted` as the primary event at $0.0006 and the automatic `apify-actor-start` event at $0.001. Disable the automatic dataset-item event and select the Store discount pricing option. The Actor source defines when to charge for an item, and Apify Console controls the published prices. [Apify monetization setup](https://docs.apify.com/actors/monetize/set-up-monetization)
