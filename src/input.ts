const MODES = ['app_details', 'search', 'reviews', 'developer'] as const;
const REVIEW_SORTS = ['newest', 'most_relevant', 'rating'] as const;
const PACKAGE_ID = /^[a-zA-Z][a-zA-Z0-9_]*(?:\.[a-zA-Z][a-zA-Z0-9_]*)+$/;
const PLAY_DETAILS = 'https://play.google.com/store/apps/details';

export interface Locale {
    country: string;
    language: string;
}

export function normalizeAppId(value: string): string {
    let id = value.trim();
    if (/^https?:\/\//i.test(id)) {
        const url = new URL(id);
        if (url.origin !== 'https://play.google.com' || url.pathname !== '/store/apps/details'
            || url.username || url.password) {
            throw new Error('expected a Google Play details URL');
        }
        id = url.searchParams.get('id') ?? '';
    }
    if (!PACKAGE_ID.test(id)) throw new Error('expected an Android package ID');
    return id;
}

export function playUrl(appId: string, locale: Locale, reviewId?: string): string {
    const params = new URLSearchParams({ id: appId, gl: locale.country, hl: locale.language });
    if (reviewId) params.set('reviewId', reviewId);
    return `${PLAY_DETAILS}?${params}`;
}

function selection<T extends string>(value: unknown, field: string, values: readonly T[]): T {
    const match = values.find((entry) => entry === value);
    if (match === undefined) throw new Error(`${field} must be one of ${values.join(', ')}`);
    return match;
}

function integer(value: unknown, field: string, min: number, max: number): number {
    if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) {
        throw new Error(`${field} must be an integer from ${min} to ${max}`);
    }
    return value;
}

function list(value: unknown, field: string): string[] {
    if (!Array.isArray(value)) throw new Error(`${field} must be an array of non-empty strings`);
    return Array.from(value, (entry, index) => {
        if (typeof entry !== 'string' || !entry.trim()) {
            throw new Error(`${field}[${index}] must be a non-empty string`);
        }
        return entry.trim();
    });
}

function localeCode(value: unknown, field: string): string {
    if (typeof value !== 'string' || !/^[a-z]{2}$/.test(value)) {
        throw new Error(`${field} must be a two-letter lowercase code`);
    }
    return value;
}

function dateCutoff(value: unknown): number | undefined {
    if (value === undefined) return undefined;
    if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
        const date = new Date(`${value}T00:00:00.000Z`);
        if (Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value) return date.getTime();
    }
    throw new Error('sinceDate must be a valid YYYY-MM-DD date');
}

export function parseInput(raw: unknown = {}) {
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
        throw new Error('Actor input must be a JSON object');
    }

    const {
        mode = 'app_details', appIds = ['com.spotify.music'], searchTerms = [], developerIds = [],
        country = 'us', language = 'en', maxItems = 100, reviewSort = 'newest',
        minRating = 1, maxRating = 5, sinceDate, enrichDetails = false, concurrency = 4,
    } = raw as Record<string, unknown>;

    const parsedMode = selection(mode, 'mode', MODES);
    const packages = list(appIds, 'appIds').map((id, index) => {
        try {
            return normalizeAppId(id);
        } catch (error) {
            throw new Error(`Invalid appIds[${index}]: ${error instanceof Error ? error.message : String(error)}`);
        }
    });
    const terms = list(searchTerms, 'searchTerms');
    const developers = list(developerIds, 'developerIds');
    const sourceField = ({
        app_details: 'appIds', reviews: 'appIds', search: 'searchTerms', developer: 'developerIds',
    } as const)[parsedMode];
    const sources = { appIds: packages, searchTerms: terms, developerIds: developers }[sourceField];
    if (!sources.length) throw new Error(`${sourceField} must contain at least one entry in ${parsedMode} mode`);

    const min = integer(minRating, 'minRating', 1, 5);
    const max = integer(maxRating, 'maxRating', 1, 5);
    if (min > max) throw new Error('minRating must be at most maxRating');
    if (typeof enrichDetails !== 'boolean') throw new Error('enrichDetails must be a boolean');

    return {
        mode: parsedMode,
        sources,
        country: localeCode(country, 'country'),
        language: localeCode(language, 'language'),
        maxItems: integer(maxItems, 'maxItems', 1, 50_000),
        reviewSort: selection(reviewSort, 'reviewSort', REVIEW_SORTS),
        minRating: min,
        maxRating: max,
        sinceDate: dateCutoff(sinceDate),
        enrichDetails,
        concurrency: integer(concurrency, 'concurrency', 1, 10),
    };
}

export type Input = ReturnType<typeof parseInput>;
