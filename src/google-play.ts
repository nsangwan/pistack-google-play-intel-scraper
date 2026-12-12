import gplay, { type IFnReviewsOptions } from 'google-play-scraper';
import type { Input } from './input.ts';
import type { SourceApp } from './records.ts';
import { PlayRequestError, withRetry } from './retry.ts';

const ORIGIN = 'https://play.google.com';
const TIMEOUT = 15_000;
const MAX_RESPONSE_BYTES = 6 * 1024 * 1024;
const LIST_RPC = 'qnKhOb';
const LIST_FIELDS = [96, 27, 4, 8, 57, 30, 110, 79, 11, 16, 49, 1, 3, 9, 12, 104, 55, 56, 51, 10, 34, 77];

// The package declarations type the sort object as a single enum value.
const sorts = gplay.sort as unknown as Record<'NEWEST' | 'HELPFULNESS' | 'RATING', NonNullable<IFnReviewsOptions['sort']>>;
const SORT = { newest: sorts.NEWEST, most_relevant: sorts.HELPFULNESS, rating: sorts.RATING };

const requestOptions = { timeout: { request: TIMEOUT }, retry: { limit: 0 } };

function libraryRequest<T>(request: () => Promise<T>) {
    return withRetry(async () => {
        try {
            return await request();
        } catch (error) {
            if (error instanceof Error) {
                const status = (error as Error & { status?: number }).status;
                if (status !== undefined || error.message.startsWith('Error requesting Google Play:')) {
                    throw new PlayRequestError(error.message, status);
                }
            }
            throw error;
        }
    });
}

async function readBody(response: Response) {
    if (!response.body) return '';
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let bytes = 0;
    let text = '';
    try {
        for (;;) {
            const { value, done } = await reader.read();
            if (done) return text + decoder.decode();
            bytes += value.byteLength;
            if (bytes > MAX_RESPONSE_BYTES) {
                await reader.cancel();
                throw new Error('Google Play response exceeded the size limit');
            }
            text += decoder.decode(value, { stream: true });
        }
    } finally {
        reader.releaseLock();
    }
}

async function requestText(url: URL, body?: URLSearchParams): Promise<string> {
    return withRetry(async () => {
        let response: Response;
        try {
            response = await fetch(url, { method: body ? 'POST' : 'GET', body, signal: AbortSignal.timeout(TIMEOUT) });
        } catch (error) {
            throw new PlayRequestError(`Error requesting Google Play: ${String(error)}`);
        }
        if (!response.ok) {
            await response.body?.cancel();
            const retryAfter = response.headers.get('retry-after');
            const retryAfterMs = retryAfter
                ? /^\d+$/.test(retryAfter) ? Number(retryAfter) * 1000 : Date.parse(retryAfter) - Date.now()
                : 0;
            throw new PlayRequestError(`Google Play returned HTTP ${response.status}`, response.status, retryAfterMs || 0);
        }
        return readBody(response);
    });
}

function at(value: unknown, ...indices: number[]): unknown {
    for (const index of indices) {
        if (typeof value !== 'object' || value === null) return undefined;
        value = (value as Record<number, unknown>)[index];
    }
    return value;
}

function array(value: unknown): unknown[] {
    return Array.isArray(value) ? value : [];
}

function str(value: unknown): string | undefined {
    return typeof value === 'string' && value.length ? value : undefined;
}

function num(value: unknown): number | undefined {
    return typeof value === 'number' ? value : undefined;
}

function developerId(link: unknown) {
    const path = str(link);
    return path ? new URL(path, ORIGIN).searchParams.get('id') ?? undefined : undefined;
}

function priceFields(amount: unknown, currency: unknown) {
    const micros = num(amount);
    return { price: micros === undefined ? undefined : micros / 1e6, free: micros === undefined ? undefined : micros === 0, currency: str(currency) };
}

function initialCard(row: unknown, wrapped: boolean): SourceApp | undefined {
    const app = wrapped ? at(row, 0) : row;
    const appId = str(at(app, 0, 0));
    const title = str(at(app, 3));
    if (!appId || !title) return undefined;
    return {
        appId, title, icon: str(at(app, 1, 3, 2)), developer: str(at(app, 14)),
        summary: str(at(app, 13, 1)), score: num(at(app, 4, 1)),
        ...priceFields(at(app, 8, 1, 0, 0), at(app, 8, 1, 0, 1)),
    };
}

function featuredCard(row: unknown): SourceApp | undefined {
    const appId = str(at(row, 16, 3, 12, 0, 0));
    const title = str(at(row, 16, 2, 0, 0));
    if (!appId || !title) return undefined;
    return {
        appId, title, icon: str(at(row, 16, 2, 95, 0, 3, 2)),
        developer: str(at(row, 16, 2, 68, 0)),
        developerId: developerId(at(row, 16, 2, 68, 1, 4, 2)),
        summary: str(at(row, 16, 2, 73, 0, 1)), score: num(at(row, 16, 2, 51, 0, 1)),
        ...priceFields(at(row, 17, 0, 2, 0, 1, 0, 0), at(row, 17, 0, 2, 0, 1, 0, 1)),
    };
}

function continuationCard(row: unknown): SourceApp | undefined {
    const appId = str(at(row, 12, 0));
    const title = str(at(row, 2));
    if (!appId || !title) return undefined;
    return {
        appId, title, icon: str(at(row, 1, 1, 0, 3, 2)),
        developer: str(at(row, 4, 0, 0, 0)),
        developerId: developerId(at(row, 4, 0, 0, 1, 4, 2)),
        summary: str(at(row, 4, 1, 1, 1, 1)), score: num(at(row, 6, 0, 2, 1, 1)),
        ...priceFields(at(row, 7, 0, 3, 2, 1, 0, 0), at(row, 7, 0, 3, 2, 1, 0, 1)),
    };
}

function cards(rows: unknown, map: (row: unknown) => SourceApp | undefined) {
    return array(rows).map(map).filter((card): card is SourceApp => card !== undefined);
}

function initialSections(html: string, key: string) {
    const data = new RegExp(`>AF_initDataCallback\\(\\{key: '${key}',[\\s\\S]*?data:([\\s\\S]*?), sideChannel: \\{\\}\\}\\);<\\/`).exec(html);
    if (!data) throw new Error('Google Play page did not contain the expected app data');
    return array(at(JSON.parse(data[1]), 0, 1));
}

function rpcData(text: string): unknown {
    if (!text.startsWith(")]}'")) throw new Error('Unexpected Google Play RPC response');
    const frames = array(JSON.parse(text.slice(5)));
    const frame = frames.find((entry) => at(entry, 0) === 'wrb.fr' && at(entry, 1) === LIST_RPC);
    const payload = at(frame, 2);
    if (typeof payload !== 'string') throw new Error('Google Play did not return a catalog page');
    return JSON.parse(payload);
}

function localeParams(input: Input) {
    return { hl: input.language, gl: input.country };
}

async function* publicListPages(input: Input, source: string): AsyncGenerator<SourceApp[]> {
    const search = input.mode === 'search';
    const numeric = !search && /^\d+$/.test(source);
    const url = new URL(search ? '/store/search' : numeric ? '/store/apps/dev' : '/store/apps/developer', ORIGIN);
    const params: Record<string, string> = search ? { c: 'apps', q: source, price: '0' } : { id: source };
    url.search = new URLSearchParams({ ...localeParams(input), ...params }).toString();
    const sections = initialSections(await requestText(url), search ? 'ds:4' : 'ds:3');
    const sectionIndex = numeric ? 21 : 22;
    const featured = search ? cards(sections, (section) => featuredCard(at(section, 23))) : [];
    const lists = sections.map((section) => at(section, sectionIndex)).filter(Array.isArray);
    const initial = lists.flatMap((list) => cards(at(list, 0), (row) => initialCard(row, !numeric)));
    yield [...featured, ...initial.filter((item) => !featured.some((app) => app.appId === item.appId))]
        .map((app) => search ? app : { ...app, developerId: source });

    const rpc = new URL('/_/PlayStoreUi/data/batchexecute', ORIGIN);
    rpc.search = new URLSearchParams({ rpcids: LIST_RPC, ...localeParams(input) }).toString();
    const seen = new Set<string>();
    for (const list of lists) {
        let token = str(at(list, 1, 3, 1));
        while (token && !seen.has(token)) {
            seen.add(token);
            // Developer "More by" responses can be a single collection without a next-page cursor.
            const size = search ? 40 : 200;
            const args = [[null, [[10, [10, size]], true, null, LIST_FIELDS], null, token]];
            const body = new URLSearchParams({ 'f.req': JSON.stringify([[[LIST_RPC, JSON.stringify(args), null, 'generic']]]) });
            const data = rpcData(await requestText(rpc, body));
            if (data === null) break;
            const catalog = at(data, 0, 0) ?? at(data, 0, 6);
            if (!Array.isArray(catalog)) throw new Error('Google Play catalog response changed shape');
            yield cards(at(catalog, 0), continuationCard)
                .map((app) => search ? app : { ...app, developerId: source });
            token = str(at(catalog, 7, 1)) ?? str(at(catalog, 1, 3, 1));
        }
    }
}

export const googlePlay = {
    app(appId: string, input: Input): Promise<SourceApp> {
        const options = {
            appId, lang: input.language, country: input.country,
            requestOptions: {
                ...requestOptions,
                hooks: {
                    afterResponse: [(response: { body: string }) => {
                        // Metadata mappings use JSON callbacks. Suppress the separate script that v10 evaluates.
                        response.body = response.body.replace(/; var AF_dataServiceRequests[\s\S]*?; var AF_initDataChunkQueue/g, '; var AF_initDataChunkQueue');
                        return response;
                    }],
                },
            },
        };
        return libraryRequest(async () => {
            const app = await gplay.app(options);
            return { ...app, developerId: app.developerId ? developerId(`?id=${app.developerId}`) : undefined };
        });
    },
    async *listPages(input: Input, source: string): AsyncGenerator<SourceApp[]> {
        const namedDeveloper = input.mode === 'developer' && !/^\d+$/.test(source);
        let example: SourceApp | undefined;
        for await (const page of publicListPages(input, source)) {
            if (namedDeveloper) example ??= page.find((app) => app.developer === source);
            yield page;
        }

        // The legacy name and numeric profile can expose different public apps.
        // Use an app from the named catalog to verify its numeric profile before following it.
        if (!example) return;
        const detail = await googlePlay.app(example.appId, input).catch(() => undefined);
        if (detail?.developer === source && detail.developerId && /^\d+$/.test(detail.developerId)) {
            yield* publicListPages(input, detail.developerId);
        }
    },
    reviews(appId: string, input: Input, nextPaginationToken?: string) {
        const options = {
            appId, lang: input.language, country: input.country, requestOptions, nextPaginationToken,
            sort: SORT[input.reviewSort], paginate: true, num: 150,
            stars: input.minRating === input.maxRating ? input.minRating : undefined,
        };
        return libraryRequest(() => gplay.reviews(options));
    },
};

export type PlaySource = typeof googlePlay;
