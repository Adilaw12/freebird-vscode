// backend/lib/anthropicModel.js — Claude model selection for Pro/Enterprise/
// trial (unmetered) requests, mirroring geminiModel.js's fallback-chain
// pattern and NOTE comment style.
//
// Haiku 5.5 serves paid requests that don't need Sonnet. Free tier stays on
// Gemini (see geminiModel.js). Callers fall back to Gemini if every candidate
// here fails rather than hard-failing a paying user's request.

const ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY;
const ANTHROPIC_VERSION = '2023-06-01';
const ANTHROPIC_URL     = 'https://api.anthropic.com/v1/messages';

// Only one candidate today — unlike Gemini's list, these aren't guessed
// alternates; add a second entry here only once it's a confirmed, real model
// id, not a placeholder.
export const ANTHROPIC_MODEL_CANDIDATES = [
    'claude-haiku-5-5'
];

// Haiku 5.5 has safety classifiers that can decline a request. Haiku 4.5 is asked instead.
export const HAIKU_AFTER_REFUSAL = ['claude-haiku-4-5-20251001'];

// Haiku 5.5 thinks by default and thinking counts against max_tokens, so leave room for it on top
// of what the caller asked for.
export const HAIKU_THINKING_HEADROOM = 4000;

/**
 * Request body for Haiku 5.5. It rejects `temperature`; effort controls how long it thinks.
 * `wantedMore` is true for work that asked for Sonnet and did not get it.
 */
export function haikuBody({ maxTokens, messages, system, wantedMore = false }) {
    return {
        max_tokens: (Number(maxTokens) || 2048) + HAIKU_THINKING_HEADROOM,
        stream: true,
        output_config: { effort: wantedMore ? 'medium' : 'low' },
        messages,
        ...(system && { system })
    };
}

/** The same request in the shape Haiku 4.5 accepts. */
export function asHaiku45(body) {
    const { output_config, ...rest } = body;
    return rest;
}

// Pro "premium" Agent-mode requests (metered monthly — see api/chat.js).
// Sonnet rejects `temperature` and always thinks, so callers must build a
// separate request body rather than reuse the Haiku one. Sonnet 5.6 costs the
// same as Sonnet 5 but half as much for cached text.
export const SONNET_MODEL_CANDIDATES = [
    'claude-sonnet-5-6',
    'claude-sonnet-5'
];

// Sonnet 5.6 can refuse security work that Sonnet 5 answers. After a refusal,
// api/chat.js asks this model instead, and keeps the licence on it for an hour.
export const SONNET_AFTER_REFUSAL = ['claude-sonnet-5'];
export const REFUSAL_STICKY_SECONDS = 60 * 60;

/**
 * Marks the end of the conversation as cacheable, so the next step of the same
 * agent run reads everything up to here at the cached price. Earlier messages
 * are left exactly as they were: any difference would lose the discount.
 */
export function cacheConversation(messages) {
    const last = messages.at(-1);
    if (!last) return messages;
    const blocks = typeof last.content === 'string' ? [{ type: 'text', text: last.content }] : last.content;
    const end = Array.isArray(blocks) ? blocks.at(-1) : null;
    if (!end || (end.type === 'text' && !end.text?.trim())) return messages; // empty text can't be cached
    return [
        ...messages.slice(0, -1),
        { ...last, content: [...blocks.slice(0, -1), { ...end, cache_control: { type: 'ephemeral' } }] }
    ];
}

/**
 * Tries each candidate model in order until one returns an ok response.
 * Same 404-only-advances semantics as fetchGeminiWithFallback — a 429/5xx/
 * safety block isn't a model-availability problem, so it returns immediately
 * rather than retrying across models.
 *
 * @param {object} body Anthropic Messages API request body (model is set per-candidate)
 * @param {RequestInit} [fetchOpts]
 * @returns {Promise<{ response: Response, modelUsed: string }>}
 */
export async function fetchAnthropicWithFallback(body, fetchOpts = {}, candidates = ANTHROPIC_MODEL_CANDIDATES) {
    let lastResponse = null;
    let lastModel = candidates[0];

    for (const model of candidates) {
        const response = await fetch(ANTHROPIC_URL, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'x-api-key': ANTHROPIC_API_KEY,
                'anthropic-version': ANTHROPIC_VERSION
            },
            body: JSON.stringify({ ...body, model }),
            ...fetchOpts
        });

        if (response.ok) {
            if (model !== candidates[0]) {
                console.warn(`Anthropic fallback engaged: primary model(s) unavailable, served via "${model}". Update ANTHROPIC_MODEL_CANDIDATES.`);
            }
            return { response, modelUsed: model };
        }

        lastResponse = response;
        lastModel = model;

        if (response.status !== 404) break; // not a "model gone" failure — don't retry across models
        console.error(`Anthropic model "${model}" returned 404 (likely deprecated) — trying next candidate`);
    }

    return { response: lastResponse, modelUsed: lastModel };
}

/** True only when the key is actually configured — callers use this to decide whether to even attempt Anthropic before falling back to Gemini. */
export function anthropicConfigured() {
    return Boolean(ANTHROPIC_API_KEY);
}
