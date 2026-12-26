// Turns a silent or broken model stream into a named error within a known time, instead of an endless wait.

export const STREAM_STALLED = 'STREAM_STALLED';
export const STREAM_DROPPED = 'STREAM_DROPPED';
/** The server said the AI provider stopped partway through its answer. */
export const STREAM_INTERRUPTED = 'STREAM_INTERRUPTED';

/** Own-key providers send no keep-alive we can rely on while a model reasons, so this is generous. */
export const PROVIDER_IDLE_MS = 120_000;

function coded(message: string, code: string): Error {
    return Object.assign(new Error(message), { code });
}

/** One read from a stream. Rejects with STREAM_STALLED if nothing at all arrives for `idleMs`. */
export async function readOrStall<T>(
    reader: { read(): Promise<T>; cancel(reason?: unknown): Promise<void> },
    idleMs: number
): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const stall = new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
            reject(coded(`The model stopped responding (nothing arrived for ${Math.round(idleMs / 1000)} seconds). Try again.`, STREAM_STALLED));
        }, idleMs);
    });
    try {
        return await Promise.race([reader.read(), stall]);
    } catch (err: any) {
        if (err?.code === STREAM_STALLED) void reader.cancel().catch(() => {});
        throw err;
    } finally {
        clearTimeout(timer);
    }
}

/** Failures where the answer was lost partway. No tool has run for that answer yet, so asking again is safe. */
export function isLostStream(err: any): boolean {
    return [STREAM_STALLED, STREAM_DROPPED, STREAM_INTERRUPTED].includes(err?.code);
}

export function droppedError(): Error {
    return coded('The connection to the AI provider dropped partway through the answer. Try again.', STREAM_DROPPED);
}
