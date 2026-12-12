import { expect, it, vi } from 'vitest';
import { PlayRequestError, withRetry } from '../src/retry.ts';

it('backs off exponentially and returns a successful retry', async () => {
    const request = vi.fn()
        .mockRejectedValueOnce(new PlayRequestError('network error'))
        .mockRejectedValueOnce(new PlayRequestError('upstream error', 503))
        .mockResolvedValue('response');
    const delay = vi.fn(async () => {});
    await expect(withRetry(request, delay)).resolves.toBe('response');
    expect(delay.mock.calls).toEqual([[300], [600]]);
});

it('honors a bounded Retry-After and stops after three total attempts', async () => {
    const request = vi.fn().mockRejectedValue(new PlayRequestError('too many requests', 429, 45_000));
    const delay = vi.fn(async () => {});
    await expect(withRetry(request, delay)).rejects.toThrow('too many requests');
    expect(request).toHaveBeenCalledTimes(3);
    expect(delay.mock.calls).toEqual([[10_000], [10_000]]);
});

it.each([new PlayRequestError('not found', 404), new SyntaxError('invalid payload')])(
    'does not retry permanent errors (%s)',
    async (error) => {
        const request = vi.fn().mockRejectedValue(error);
        const delay = vi.fn(async () => {});
        await expect(withRetry(request, delay)).rejects.toBe(error);
        expect(request).toHaveBeenCalledOnce();
        expect(delay).not.toHaveBeenCalled();
    },
);
