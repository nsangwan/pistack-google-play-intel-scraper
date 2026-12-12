import type { Input } from './input.ts';
import { normalizeApp, normalizeReview, reviewMatches, type DatasetRecord } from './records.ts';
import type { PlaySource } from './google-play.ts';

export const ITEM_EVENT = 'item-extracted';
const WRITE_BATCH_SIZE = 20;

export interface Output {
    chargeableWithinLimit?(): number;
    charge(request: { eventName: typeof ITEM_EVENT; count: number }): Promise<{
        chargedCount: number;
        eventChargeLimitReached: boolean;
    }>;
    push(records: DatasetRecord[]): Promise<void>;
    warn(message: string): void;
}

export interface Summary {
    mode: Input['mode'];
    country: string;
    language: string;
    appsExtracted: number;
    reviewsExtracted: number;
    duplicatesSkipped: number;
    errors: number;
    chargeLimitReached: boolean;
    durationMs: number;
}

export function createSummary(input: Input): Summary {
    return {
        mode: input.mode, country: input.country, language: input.language,
        appsExtracted: 0, reviewsExtracted: 0, duplicatesSkipped: 0, errors: 0,
        chargeLimitReached: false, durationMs: 0,
    };
}

export async function scrape(input: Input, play: PlaySource, output: Output, summary = createSummary(input)) {
    const start = Date.now();
    const scrapedAt = new Date(start).toISOString();
    const seen = new Set<string>();
    const sources = input.sources.values();
    const remaining = () => input.maxItems - summary.appsExtracted - summary.reviewsExtracted;
    let failed = false;
    const stopped = () => failed || summary.chargeLimitReached || remaining() <= 0;
    let writes = Promise.resolve();

    // Maintain a shared request limit across source workers and optional detail enrichment.
    let slots = input.concurrency;
    const waiting: Array<() => void> = [];
    async function request<T>(operation: () => Promise<T>): Promise<T> {
        if (slots > 0) slots--;
        else await new Promise<void>((ready) => waiting.push(ready));
        try {
            return await operation();
        } finally {
            const ready = waiting.shift();
            if (ready) ready();
            else slots++;
        }
    }

    function report(source: string, error: unknown) {
        summary.errors++;
        output.warn(`${input.mode} [${source}]: ${error instanceof Error ? error.message : String(error)}`);
    }

    function submit(records: DatasetRecord[]) {
        const write = writes.then(async () => {
            if (stopped()) return;
            const selected: DatasetRecord[] = [];
            for (const record of records) {
                if (seen.has(record.id)) {
                    summary.duplicatesSkipped++;
                    continue;
                }
                if (selected.length >= remaining()) break;
                seen.add(record.id);
                selected.push(record);
            }
            if (!selected.length) return;

            const count = Math.min(selected.length, output.chargeableWithinLimit?.() ?? Infinity);
            if (count === 0) {
                summary.chargeLimitReached = true;
                return;
            }
            const charge = await output.charge({ eventName: ITEM_EVENT, count });
            if (!Number.isInteger(charge.chargedCount) || charge.chargedCount < 0
                || charge.chargedCount > count) {
                throw new Error('Apify returned an invalid item-extracted charge count');
            }
            summary.chargeLimitReached = charge.eventChargeLimitReached || charge.chargedCount < selected.length;
            const paid = selected.slice(0, charge.chargedCount);
            if (!paid.length) return;
            await output.push(paid);
            for (const item of paid) {
                if (item.recordType === 'app') summary.appsExtracted++;
                else summary.reviewsExtracted++;
            }
        });
        writes = write.catch(() => { failed = true; });
        return write;
    }

    async function* appRecords(source: string): AsyncGenerator<DatasetRecord[]> {
        if (input.mode === 'app_details') {
            const app = await request(() => play.app(source, input));
            yield [normalizeApp(app, input, scrapedAt)];
            return;
        }

        const pages = play.listPages(input, source);
        try {
            while (!stopped()) {
                const page = await request(() => pages.next());
                if (page.done) return;
                const enrich = input.mode === 'search' && input.enrichDetails;
                const batchSize = enrich ? input.concurrency : WRITE_BATCH_SIZE;
                for (let offset = 0; offset < page.value.length && !stopped(); offset += batchSize) {
                    const cards = page.value.slice(offset, offset + batchSize);
                    const rows = await Promise.all(cards.map(async (card) => {
                        try {
                            if (enrich && !seen.has(`app:${card.appId}:${input.country}:${input.language}`)) {
                                try {
                                    const app = await request(() => play.app(card.appId, input));
                                    return normalizeApp(app, input, scrapedAt);
                                } catch (error) {
                                    report(card.appId, error);
                                }
                            }
                            return normalizeApp(card, input, scrapedAt);
                        } catch (error) {
                            report(card.appId, error);
                            return undefined;
                        }
                    }));
                    yield rows.filter((row): row is NonNullable<typeof row> => row !== undefined);
                }
            }
        } finally {
            await pages.return(undefined);
        }
    }

    async function* reviewRecords(appId: string): AsyncGenerator<DatasetRecord[]> {
        const cursors = new Set<string>();
        let cursor: string | undefined;
        do {
            const page = await request(() => play.reviews(appId, input, cursor));
            if (stopped()) return;
            const records: DatasetRecord[] = [];
            let pastCutoff = false;
            for (const raw of page.data) {
                try {
                    const review = normalizeReview(raw, appId, input, scrapedAt);
                    if (input.reviewSort === 'newest' && input.sinceDate !== undefined
                        && Date.parse(review.at) < input.sinceDate) {
                        pastCutoff = true;
                    }
                    if (reviewMatches(review, input)) records.push(review);
                } catch (error) {
                    report(appId, error);
                }
            }

            for (let offset = 0; offset < records.length && !stopped(); offset += WRITE_BATCH_SIZE) {
                yield records.slice(offset, offset + WRITE_BATCH_SIZE);
            }
            cursor = page.nextPaginationToken ?? undefined;
            if (pastCutoff || !cursor || cursors.has(cursor)) return;
            cursors.add(cursor);
        } while (!stopped());
    }

    async function worker() {
        while (!stopped()) {
            const next = sources.next();
            if (next.done) return;
            const source = next.value;
            const batches = input.mode === 'reviews' ? reviewRecords(source) : appRecords(source);
            try {
                while (!stopped()) {
                    const batch = await batches.next().catch((error: unknown) => {
                        report(source, error);
                        return undefined;
                    });
                    if (!batch || batch.done) break;
                    if (batch.value.length > 0) await submit(batch.value);
                }
            } finally {
                await batches.return(undefined);
            }
        }
    }

    try {
        summary.chargeLimitReached = output.chargeableWithinLimit?.() === 0;
        const results = await Promise.allSettled(Array.from(
            { length: Math.min(input.concurrency, input.sources.length) }, worker,
        ));
        const failure = results.find((result) => result.status === 'rejected');
        if (failure) {
            report('output', failure.reason);
            throw failure.reason;
        }
        return summary;
    } finally {
        summary.durationMs = Date.now() - start;
    }
}
