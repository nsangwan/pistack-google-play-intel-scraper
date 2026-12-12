import type { IReviewsItem } from 'google-play-scraper';
import { expect, it, vi } from 'vitest';
import type { PlaySource } from '../src/google-play.ts';
import { parseInput } from '../src/input.ts';
import { type DatasetRecord, type SourceApp } from '../src/records.ts';
import { createSummary, scrape, type Output } from '../src/scrape.ts';

const SPOTIFY = 'com.spotify.music';
const WHATSAPP = 'com.whatsapp';

function review(id: string, date: string, score: number): IReviewsItem {
    return {
        id, date, score, text: id, userName: 'Example user', thumbsUp: 0,
        scoreText: String(score), version: '1.0', title: '', userImage: '',
        url: '', replyDate: '', replyText: '', criterias: [],
    };
}

function fixture(overrides: Partial<PlaySource> = {}): PlaySource {
    return {
        app: vi.fn(async (appId) => ({ appId, title: appId, description: 'Full description', ratings: 100 })),
        listPages: vi.fn(async function* () {
            yield [{ appId: SPOTIFY, title: 'Spotify' }, { appId: WHATSAPP, title: 'WhatsApp' }];
        }),
        reviews: vi.fn(async () => ({ data: [] })),
        ...overrides,
    };
}

function sink(available = Infinity) {
    const records: DatasetRecord[] = [];
    const output = {
        charge: vi.fn(async ({ count }: Parameters<Output['charge']>[0]) => {
            const chargedCount = Math.min(count, available);
            available -= chargedCount;
            return { chargedCount, eventChargeLimitReached: available === 0 };
        }),
        push: vi.fn(async (rows: DatasetRecord[]) => { records.push(...rows); }),
        warn: vi.fn(),
    } satisfies Output;
    return { records, output };
}

it('deduplicates normalized packages across concurrent sources and charges only unique rows', async () => {
    const source = fixture();
    const { output, records } = sink();
    const input = parseInput({
        appIds: [SPOTIFY, `https://play.google.com/store/apps/details?id=${SPOTIFY}`, WHATSAPP],
        country: 'de', language: 'de',
    });
    const summary = await scrape(input, source, output);
    expect(summary).toMatchObject({ appsExtracted: 2, duplicatesSkipped: 1, errors: 0, chargeLimitReached: false });
    expect(records.map((row) => row.id).sort()).toEqual(['app:com.spotify.music:de:de', 'app:com.whatsapp:de:de']);
    expect(output.charge.mock.calls).toEqual([
        [{ eventName: 'item-extracted', count: 1 }], [{ eventName: 'item-extracted', count: 1 }],
    ]);
    expect(records[0]).toMatchObject({ country: 'de', language: 'de', ratingsCount: 100, privacyPolicy: null });
});

it('charges one batch and writes only its paid prefix before stopping all workers', async () => {
    const { output, records } = sink(1);
    const source = fixture();
    const input = parseInput({ mode: 'search', searchTerms: ['a', 'b', 'c'], concurrency: 2 });
    const summary = await scrape(input, source, output);
    expect(summary).toMatchObject({ appsExtracted: 1, chargeLimitReached: true });
    expect(records).toHaveLength(1);
    expect(output.charge).toHaveBeenCalledExactlyOnceWith({ eventName: 'item-extracted', count: 2 });
    expect(source.listPages).toHaveBeenCalledTimes(2);
});

it.each([0, 2])('honors a zero or exact budget (%i)', async (budget) => {
    const { output, records } = sink(budget);
    const source = fixture();
    const summary = await scrape(parseInput({ mode: 'search', searchTerms: ['a', 'b'] }), source, output);
    expect(summary.chargeLimitReached).toBe(true);
    expect(summary.appsExtracted).toBe(budget);
    expect(records).toHaveLength(budget);
    expect(output.charge).toHaveBeenCalledOnce();
    expect(output.push).toHaveBeenCalledTimes(budget === 0 ? 0 : 1);
});

it('stops on a partial charge even when the provider omits the limit flag', async () => {
    const { output, records } = sink();
    output.charge.mockResolvedValue({ chargedCount: 1, eventChargeLimitReached: false });
    const summary = await scrape(parseInput({ mode: 'search', searchTerms: ['a'] }), fixture(), output);
    expect(summary.chargeLimitReached).toBe(true);
    expect(records).toHaveLength(1);
});

it('caps requests at the budget before calling the SDK and skips HTTP at a zero starting budget', async () => {
    const { output, records } = sink(1);
    const input = parseInput({ mode: 'search', searchTerms: ['a'] });
    const source = fixture();
    const summary = await scrape(input, source, { ...output, chargeableWithinLimit: () => 1 });
    expect(output.charge).toHaveBeenCalledExactlyOnceWith({ eventName: 'item-extracted', count: 1 });
    expect(records).toHaveLength(1);
    expect(summary.chargeLimitReached).toBe(true);

    const noBudget = fixture();
    const emptySummary = await scrape(input, noBudget, { ...output, chargeableWithinLimit: () => 0 });
    expect(noBudget.listPages).not.toHaveBeenCalled();
    expect(output.charge).toHaveBeenCalledOnce();
    expect(emptySummary).toMatchObject({ chargeLimitReached: true, appsExtracted: 0 });
});

it('enforces a run-wide maxItems across concurrent sources', async () => {
    const { output, records } = sink();
    const input = parseInput({ mode: 'developer', developerIds: ['A', '123'], maxItems: 1 });
    const summary = await scrape(input, fixture(), output);
    expect(summary.appsExtracted).toBe(1);
    expect(records).toHaveLength(1);
    expect(output.charge).toHaveBeenCalledExactlyOnceWith({ eventName: 'item-extracted', count: 1 });
});

it('filters inclusively by score and date and stops newest pagination at older reviews', async () => {
    const source = fixture({
        reviews: vi.fn().mockResolvedValue({
            data: [
                review('new-low', '2026-12-11T00:00:00Z', 2),
                review('new-high', '2026-12-10T01:00:00Z', 5),
                review('boundary', '2026-12-10T00:00:00Z', 4),
                review('old', '2026-12-09T23:59:59Z', 5),
            ],
            nextPaginationToken: 'next',
        }),
    });
    const input = parseInput({ mode: 'reviews', minRating: 4, maxRating: 5, sinceDate: '2026-12-10' });
    const { output, records } = sink();
    const summary = await scrape(input, source, output);
    expect(source.reviews).toHaveBeenCalledOnce();
    expect(summary.reviewsExtracted).toBe(2);
    expect(records).toMatchObject([
        { reviewId: 'new-high', recordType: 'review', thumbsUp: 0, replyDate: null, reviewVersion: '1.0' },
        { reviewId: 'boundary', at: '2026-12-10T00:00:00.000Z' },
    ]);
});

it.each(['rating', 'most_relevant'])('keeps paging through filtered rows with %s sort', async (reviewSort) => {
    const repeated = review('recent', '2026-12-10', 2);
    const source = fixture({
        reviews: vi.fn()
            .mockResolvedValueOnce({ data: [review('old', '2026-12-01', 2)], nextPaginationToken: 'second' })
            .mockResolvedValueOnce({ data: [repeated, repeated, review('too-high', '2026-12-12', 3)], nextPaginationToken: 'second' }),
    });
    const input = parseInput({ mode: 'reviews', reviewSort, minRating: 2, maxRating: 2, sinceDate: '2026-12-10' });
    const { output, records } = sink();
    const summary = await scrape(input, source, output);
    expect(source.reviews).toHaveBeenCalledTimes(2);
    expect(source.reviews).toHaveBeenLastCalledWith(SPOTIFY, input, 'second');
    expect(summary).toMatchObject({ reviewsExtracted: 1, duplicatesSkipped: 1 });
    expect(records).toMatchObject([{ reviewId: 'recent', score: 2 }]);
});

it('keeps a search card when its detail request fails and preserves default card-only searches', async () => {
    const source = fixture({
        app: vi.fn<(appId: string) => Promise<SourceApp>>()
            .mockResolvedValueOnce({ appId: SPOTIFY, title: 'Spotify', description: 'Expanded details' })
            .mockRejectedValueOnce(new Error('unavailable')),
    });
    const { output, records } = sink();
    await scrape(parseInput({ mode: 'search', searchTerms: ['a'] }), source, sink().output);
    expect(source.app).not.toHaveBeenCalled();
    const summary = await scrape(parseInput({ mode: 'search', searchTerms: ['a'], enrichDetails: true }), source, output);
    expect(summary).toMatchObject({ appsExtracted: 2, errors: 1 });
    expect(records).toMatchObject([{ description: 'Expanded details' }, { title: 'WhatsApp', description: null }]);
    expect(output.warn).toHaveBeenCalledOnce();
});

it('does not recharge or continue writing after a storage failure', async () => {
    const { output } = sink();
    output.push.mockRejectedValue(new Error('storage failure'));
    const input = parseInput({ appIds: [SPOTIFY, WHATSAPP] });
    const summary = createSummary(input);
    await expect(scrape(input, fixture(), output, summary)).rejects.toThrow('storage failure');
    expect(output.charge).toHaveBeenCalledOnce();
    expect(summary).toMatchObject({ appsExtracted: 0, errors: 1 });
});
