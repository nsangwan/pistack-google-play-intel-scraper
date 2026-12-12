import { describe, expect, it } from 'vitest';
import { normalizeAppId, parseInput } from '../src/input.ts';

describe('Actor input', () => {
    it('defaults to Spotify with the documented locale and limits', () => {
        expect(parseInput()).toMatchObject({
            mode: 'app_details', sources: ['com.spotify.music'], country: 'us', language: 'en',
            maxItems: 100, reviewSort: 'newest', minRating: 1, maxRating: 5,
            enrichDetails: false, concurrency: 4,
        });
    });

    it('normalizes a package ID and a localized URL with an encoded ID', () => {
        expect(normalizeAppId(' com.spotify.music ')).toBe('com.spotify.music');
        expect(normalizeAppId('https://play.google.com/store/apps/details?hl=de&id=com%2Espotify.music&gl=de'))
            .toBe('com.spotify.music');
    });

    it.each([
        'https://store.example/store/apps/details?id=com.spotify.music',
        'https://play.google.com/store/apps/category?id=com.spotify.music',
        'https://user@play.google.com/store/apps/details?id=com.spotify.music',
        'https://play.google.com/store/apps/details?hl=en',
        'com.spotify.music extra',
        'com..music',
        'com.1spotify',
    ])('rejects invalid app references (%s)', (value) => {
        expect(() => normalizeAppId(value)).toThrow();
    });

    it('cleans source strings without changing search terms or developer identifiers', () => {
        expect(parseInput({ mode: 'search', searchTerms: [' AI notes '] }).sources).toEqual(['AI notes']);
        expect(parseInput({ mode: 'developer', developerIds: [' Spotify AB ', '5700313618786177705'] }).sources)
            .toEqual(['Spotify AB', '5700313618786177705']);
    });

    it('uses UTC midnight for a valid leap day', () => {
        expect(parseInput({ sinceDate: '2024-02-29' }).sinceDate).toBe(Date.UTC(2024, 1, 29));
    });

    const invalid: Array<[unknown, RegExp]> = [
        [[], /JSON object/],
        [null, /JSON object/],
        [{ mode: 'catalog' }, /mode/],
        [{ mode: 'search' }, /searchTerms/],
        [{ mode: 'developer', developerIds: ['  '] }, /developerIds\[0\]/],
        [{ mode: 'reviews', appIds: [] }, /appIds/],
        [{ appIds: ['no-package'] }, /appIds\[0\]/],
        [{ appIds: [123] }, /appIds\[0\]/],
        [{ appIds: [,'com.spotify.music'] }, /appIds\[0\]/],
        [{ searchTerms: 'notion' }, /searchTerms/],
        [{ country: 'US' }, /country/],
        [{ language: 'en-US' }, /language/],
        [{ maxItems: 50_001 }, /maxItems/],
        [{ maxItems: 1.2 }, /maxItems/],
        [{ concurrency: 0 }, /concurrency/],
        [{ concurrency: '4' }, /concurrency/],
        [{ reviewSort: 'unknown' }, /reviewSort/],
        [{ minRating: 4, maxRating: 3 }, /minRating/],
        [{ maxRating: 6 }, /maxRating/],
        [{ sinceDate: null }, /sinceDate/],
        [{ sinceDate: '2025-02-29' }, /sinceDate/],
        [{ sinceDate: '2026-01-01T00:00:00Z' }, /sinceDate/],
        [{ enrichDetails: 'false' }, /enrichDetails/],
    ];

    it.each(invalid)('rejects malformed input %j', (value, error) => {
        expect(() => parseInput(value)).toThrow(error);
    });
});
