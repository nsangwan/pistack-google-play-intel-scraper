import { Actor, ActorInputError, ApifyFileSystemStorageBackend, log } from 'apify';
import { googlePlay } from './google-play.ts';
import { parseInput } from './input.ts';
import { createSummary, ITEM_EVENT, scrape } from './scrape.ts';

const { testPayPerEvent, isAtHome, storageDir, inputKey } = Actor.configuration;
// The SDK simulates synthetic charges on its default local backend. This Actor uses only its custom item event.
const storage = testPayPerEvent && !isAtHome
    ? new ApifyFileSystemStorageBackend({ localDataDirectory: storageDir, inputKey })
    : undefined;

await Actor.main(async () => {
    const raw = await Actor.getInput().catch((error: unknown) => {
        if (error instanceof ActorInputError && error.code === 'NOT_FOUND') return {};
        throw error;
    });
    const input = parseInput(raw);
    const summary = createSummary(input);

    try {
        const charging = Actor.getChargingManager();
        if (Actor.isAtHome()) {
            const { perEventPrices } = charging.getPricingInfo();
            if (!charging.isPayPerEvent || !(perEventPrices[ITEM_EVENT] > 0)
                || perEventPrices['apify-default-dataset-item'] > 0) {
                throw new Error('Configure Pay-Per-Event pricing for item-extracted in Apify Console and disable automatic dataset-item charges');
            }
        }

        await scrape(input, googlePlay, {
            chargeableWithinLimit: () => charging.calculateMaxEventChargeCountWithinLimit(ITEM_EVENT),
            charge: (options) => charging.isPayPerEvent
                ? Actor.charge(options)
                : Promise.resolve({ chargedCount: options.count, eventChargeLimitReached: false }),
            push: (records) => Actor.pushData(records),
            warn: (message) => log.warning(message),
        }, summary);
        if (summary.errors && summary.appsExtracted + summary.reviewsExtracted === 0 && !summary.chargeLimitReached) {
            throw new Error('Google Play requests produced no records and reported errors. See the run log for details.');
        }
    } finally {
        await Actor.setValue('SUMMARY', summary);
        log.info('Scrape summary', { ...summary });
    }
}, { storage });
