// backend/lib/templatePrompts.js — where the paid template prompt text lives.
//
// This repository is public, so the text is kept in Redis under one key, as a
// { [templateId]: prompt } object. templateCatalog.js holds only the names and
// descriptions, which the extension shows to everyone anyway.

export const PROMPTS_KEY = 'templates:prompts';
const CACHE_MS = 5 * 60 * 1000;
let cache = null; // { prompts, ts }

const usable = p => p && typeof p === 'object' && !Array.isArray(p) && Object.keys(p).length > 0;

/**
 * The prompts, read from Redis. If the key doesn't exist yet and `seed` is
 * given, it is written once (never over an existing value) and read back, so
 * what is returned has always really come from the store.
 * A failed read reuses the last good copy; with none, it throws.
 */
export async function loadTemplatePrompts(redis, seed = null, now = Date.now()) {
    if (cache && now - cache.ts < CACHE_MS) return cache.prompts;
    try {
        let prompts = await redis.get(PROMPTS_KEY);
        if (!usable(prompts) && usable(seed)) {
            await redis.set(PROMPTS_KEY, seed, { nx: true });
            prompts = await redis.get(PROMPTS_KEY);
        }
        if (!usable(prompts)) throw new Error(`${PROMPTS_KEY} is missing or empty`);
        cache = { prompts, ts: now };
        return prompts;
    } catch (err) {
        if (cache) return cache.prompts;
        throw err;
    }
}

/** Tests only. */
export function resetTemplatePromptCache() { cache = null; }
