// backend/lib/streamProtocol.js — lets the extension tell "still thinking" from "dead", and "finished" from "cut off".
//
// The reply is plain text, so silence used to be ambiguous and a provider failure partway through looked exactly
// like a complete answer. Clients that send streamProtocol: 2 also get three control characters, which never occur
// in model text (they are stripped from it):
//   \u0000  heartbeat, every 10s
//   \u0004  the answer is complete
//   \u0015  the AI provider failed partway
// Older extension versions don't ask for this and get exactly the plain text they always did.

export const HEARTBEAT = '\u0000';
export const COMPLETE = '\u0004';
export const FAILED = '\u0015';
const HEARTBEAT_MS = 10_000;

export function createReplyStream(res, enabled, heartbeatMs = HEARTBEAT_MS) {
    let ended = false;
    let wroteText = false;
    if (enabled) {
        res.setHeader('X-Stream-Protocol', '2');
        res.write(HEARTBEAT); // sends the headers now, so the client knows the model accepted the request
    }
    const timer = enabled ? setInterval(() => res.write(HEARTBEAT), heartbeatMs) : null;
    return {
        get wroteText() { return wroteText; },
        write(text) {
            if (ended) return;
            wroteText = true;
            res.write(enabled ? text.replace(/[\u0000\u0004\u0015]/g, '') : text);
        },
        /** Stops the heartbeat. Call before any await that may outlive the reply. */
        end(ok) {
            if (ended) return;
            ended = true;
            if (timer) clearInterval(timer);
            if (enabled) res.write(ok ? COMPLETE : FAILED);
            res.end();
        }
    };
}

/** reader.read() that rejects when the provider sends nothing at all for `ms`. */
export async function readWithIdleLimit(reader, ms) {
    let timer;
    const idle = new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(`provider sent nothing for ${ms / 1000}s`)), ms);
    });
    try {
        return await Promise.race([reader.read(), idle]);
    } finally {
        clearTimeout(timer);
    }
}
