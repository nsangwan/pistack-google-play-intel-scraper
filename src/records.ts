import type { IAppItemFullDetail, IReviewsItem } from 'google-play-scraper';
import { normalizeAppId, playUrl, type Input, type Locale } from './input.ts';

// The library types omit several actual response fields and mark optional data as required.
export type SourceApp = Partial<IAppItemFullDetail> & {
    appId: string;
    title: string;
    privacyPolicy?: string;
};

const optionalString = (value: unknown) => typeof value === 'string' && value.length > 0 ? value : null;
const optionalNumber = (value: unknown) => typeof value === 'number' && Number.isFinite(value) ? value : null;
const optionalBoolean = (value: unknown) => typeof value === 'boolean' ? value : null;

function isoDate(value: unknown) {
    if (typeof value !== 'string' && typeof value !== 'number') return null;
    const date = new Date(value);
    return Number.isFinite(date.getTime()) ? date.toISOString() : null;
}

export function normalizeApp(app: SourceApp, locale: Locale, scrapedAt: string) {
    const appId = normalizeAppId(app.appId);
    if (!app.title?.trim()) throw new Error(`Google Play returned an app without a title for ${appId}`);
    return {
        id: `app:${appId}:${locale.country}:${locale.language}`,
        recordType: 'app' as const,
        appId,
        url: playUrl(appId, locale),
        title: app.title,
        summary: optionalString(app.summary),
        description: optionalString(app.description),
        developer: optionalString(app.developer),
        developerId: optionalString(app.developerId),
        developerEmail: optionalString(app.developerEmail),
        developerWebsite: optionalString(app.developerWebsite),
        privacyPolicy: optionalString(app.privacyPolicy),
        genre: optionalString(app.genre),
        genreId: optionalString(app.genreId),
        score: optionalNumber(app.score),
        ratingsCount: optionalNumber(app.ratings),
        reviewsCount: optionalNumber(app.reviews),
        installs: optionalString(app.installs),
        minInstalls: optionalNumber(app.minInstalls),
        free: optionalBoolean(app.free),
        price: optionalNumber(app.price),
        currency: optionalString(app.currency),
        offersIAP: optionalBoolean(app.offersIAP),
        inAppProductPrice: optionalString(app.IAPRange),
        androidVersion: optionalString(app.androidVersion),
        contentRating: optionalString(app.contentRating),
        released: optionalString(app.released),
        updated: isoDate(app.updated),
        version: optionalString(app.version),
        recentChanges: optionalString(app.recentChanges),
        icon: optionalString(app.icon),
        screenshots: app.screenshots?.filter((url) => typeof url === 'string' && url.length > 0) ?? [],
        country: locale.country,
        language: locale.language,
        scrapedAt,
    };
}

export function normalizeReview(review: IReviewsItem, appId: string, locale: Locale, scrapedAt: string) {
    const { id: reviewId, score } = review;
    const at = isoDate(review.date);
    if (!reviewId || !Number.isInteger(score) || score < 1 || score > 5 || !at) {
        throw new Error(`Google Play returned a review with an invalid ID, score or date for ${appId}`);
    }
    return {
        id: `review:${appId}:${locale.country}:${locale.language}:${reviewId}`,
        recordType: 'review' as const,
        appId,
        reviewId,
        userName: optionalString(review.userName),
        score,
        text: optionalString(review.text),
        thumbsUp: optionalNumber(review.thumbsUp),
        reviewVersion: optionalString(review.version),
        at,
        replyText: optionalString(review.replyText),
        replyDate: isoDate(review.replyDate),
        url: playUrl(appId, locale, reviewId),
        country: locale.country,
        language: locale.language,
        scrapedAt,
    };
}

export type ReviewRecord = ReturnType<typeof normalizeReview>;
export type DatasetRecord = ReturnType<typeof normalizeApp> | ReviewRecord;

export function reviewMatches(review: ReviewRecord, input: Input): boolean {
    return review.score >= input.minRating && review.score <= input.maxRating
        && (input.sinceDate === undefined || Date.parse(review.at) >= input.sinceDate);
}
