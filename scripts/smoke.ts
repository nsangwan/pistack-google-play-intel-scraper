import assert from 'node:assert/strict';
import { googlePlay } from '../src/google-play.ts';
import { parseInput } from '../src/input.ts';
import type { DatasetRecord } from '../src/records.ts';
import { scrape } from '../src/scrape.ts';

async function run(raw: unknown) {
    const input = parseInput(raw);
    const records: DatasetRecord[] = [];
    const summary = await scrape(input, googlePlay, {
        async charge({ count }) {
            return { chargedCount: count, eventChargeLimitReached: false };
        },
        async push(batch) {
            records.push(...batch);
        },
        warn: console.warn,
    });
    assert.equal(summary.errors, 0, input.mode);
    assert.ok(records.length > 0, input.mode);
    assert.equal(new Set(records.map((record) => record.id)).size, records.length);
    assert.ok(records.every((record) => record.country === input.country && record.language === input.language));
    console.log(`${input.mode}: ${records.length} live normalized records`);
    return records;
}

const details = await run({
    appIds: ['https://play.google.com/store/apps/details?id=com.spotify.music', 'com.whatsapp'],
});
assert.equal(details.length, 2);
assert.deepEqual(new Set(details.map((item) => item.appId)), new Set(['com.spotify.music', 'com.whatsapp']));
assert.ok(details.every((item) => item.recordType === 'app' && item.title && item.description && item.developer));

const search = await run({ mode: 'search', searchTerms: ['notion'], maxItems: 25 });
assert.equal(search.length, 25, 'Notion search should include continuation results');
assert.ok(search.every((item) => item.recordType === 'app' && item.title));
assert.ok(search.some((item) => item.appId === 'notion.id'));

const enriched = await run({ mode: 'search', searchTerms: ['notion'], enrichDetails: true, maxItems: 2 });
assert.ok(enriched.every((item) => item.recordType === 'app' && item.description));

const reviews = await run({ mode: 'reviews', appIds: ['com.spotify.music'], maxItems: 10 });
assert.equal(reviews.length, 10);
assert.ok(reviews.every((item) => item.recordType === 'review' && item.reviewId && item.at && item.score >= 1 && item.score <= 5));

const namedDeveloper = await run({ mode: 'developer', developerIds: ['Spotify AB'] });
assert.ok(namedDeveloper.some((item) => item.appId === 'com.spotify.music'));

const numericDeveloper = await run({
    mode: 'developer', developerIds: ['5700313618786177705'], maxItems: 25,
});
assert.equal(numericDeveloper.length, 25, 'Google LLC should include continuation results');
assert.ok(numericDeveloper.every((item) => item.recordType === 'app' && item.developerId === '5700313618786177705'));
