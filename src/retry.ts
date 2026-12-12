import { setTimeout as sleep } from 'node:timers/promises';

export class PlayRequestError extends Error {
    readonly status?: number;
    readonly retryAfterMs?: number;

    constructor(message: string, status?: number, retryAfterMs?: number) {
        super(message);
        this.status = status;
        this.retryAfterMs = retryAfterMs;
    }
}

function retryable(error: unknown): boolean {
    if (!(error instanceof PlayRequestError)) return false;
    const { status } = error;
    return status === undefined || status === 408 || status === 429 || status >= 500;
}

export async function withRetry<T>(request: () => Promise<T>, delay = sleep): Promise<T> {
    for (let attempt = 0; ; attempt++) {
        try {
            return await request();
        } catch (error) {
            if (attempt >= 2 || !retryable(error)) throw error;
            const backoff = Math.max(300 * 2 ** attempt, (error as PlayRequestError).retryAfterMs ?? 0);
            await delay(Math.min(backoff, 10_000));
        }
    }
}
