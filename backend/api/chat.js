// api/chat.js  —  Freebird cloud AI endpoint
// Free tier proxies to Gemini (see geminiModel.js); Pro/Enterprise/trial
// (unmetered) traffic proxies to Claude Haiku 5.5 (see anthropicModel.js),
// falling back to Gemini if Anthropic is unreachable. Called by CloudProvider
// in the VS Code extension.
//
// Request:  POST /api/chat
//   { messages: [{role, content}], sessionId: string, maxTokens?: number }
//
// Response: streaming text/plain (one chunk per line)
//   or { error, code } on failure
//
// Quota is enforced server-side using Redis (same db as telemetry).
// 10 free edits per sessionId per UTC day (cut from 20 on 2026-09-14 — see
// README/CHANGELOG for the announcement and rationale).
// Quota is only incremented on successful responses — failed requests are never charged.

import { Redis } from '@upstash/redis';
import { createHash } from 'crypto';
import { verifySession } from '../lib/authToken.js';
import { resolveLicenseKey } from '../lib/licenseResolve.js';
import { isLicenseActive, hasTemplateLibraryAccess, FREE_TEMPLATE_IDS } from '../lib/license.js';
import { TEMPLATE_CATALOG } from '../lib/templateCatalog.js';
import { templateHaikuDailyLimit } from '../lib/templateWelcome.js';
import { fetchGeminiWithFallback, PRO_GEMINI_MODEL_CANDIDATES } from '../lib/geminiModel.js';
import { geminiChunkText, GEMINI_THINKING_HEADROOM } from '../lib/geminiText.js';
import { fetchAnthropicWithFallback, anthropicConfigured, cacheConversation, haikuBody, asHaiku45, HAIKU_AFTER_REFUSAL, SONNET_MODEL_CANDIDATES, SONNET_AFTER_REFUSAL, REFUSAL_STICKY_SECONDS } from '../lib/anthropicModel.js';
import { quotaKeysFor, reserveQuota, refundQuota, reserveSingleCounter } from '../lib/quota.js';
import { textOnlyContent } from '../lib/messageContent.js';
import { createLineSplitter } from '../lib/sseLines.js';
import { fimConfig, fimComplete, inRollout, splitAtCursor } from '../lib/fim.js';
import { createReplyStream, readWithIdleLimit } from '../lib/streamProtocol.js';
import { reserveAgentTrial, refundAgentTrial, AGENT_TRIAL_MAX_TOKENS } from '../lib/agentTrial.js';
import { createUsageTracker, usageAudience, modelFamily, priceFamily, recordUsage } from '../lib/usageStats.js';

const redis = Redis.fromEnv();

const GEMINI_API_KEY = process.env.GEMINI_API_KEY;

const DAILY_LIMIT    = 10;  // chat/edits, per machine/session per day
const IP_DAILY_LIMIT = 200; // per IP per day — higher so shared networks (offices, VPNs) aren't blocked
const QUOTA_TTL      = 24 * 60 * 60; // 1 day in seconds

// Tab completions have their own, much larger bucket (see lib/quota.js).
// 100/day ≈ 3,000/month — above Copilot Free's completion allowance. Served
// by Gemini, so the cost per completion stays small even at this volume.
const COMPLETION_DAILY_LIMIT    = 100;
const COMPLETION_IP_DAILY_LIMIT = 1000;
// Pro/Team/trial completions skip the free bucket, but still get a per-license
// ceiling so one runaway editor can't generate unbounded cost. Completions are
// routed to Gemini for paid users too (Haiku is for chat and agent work).
const PRO_COMPLETION_DAILY_LIMIT = 200;
// isTabCompletion is client-supplied, so a modified client could label a chat
// message as a "completion" to use the larger bucket. Capping output length
// for that bucket makes it useless for real chat (completions request 128).
const COMPLETION_MAX_TOKENS     = 256;

// Once REQUIRE_AUTH=true is set in Vercel, unauthenticated requests (no valid
// GitHub session token) are rejected outright instead of falling back to the
// old, spoofable machine-id/IP scheme. Leave unset/false during rollout so
// installs still on older extension versions keep working, then flip it on
// once telemetry shows most active users are on a version that signs in.
const REQUIRE_AUTH = process.env.REQUIRE_AUTH === 'true';

// Cost circuit breaker: max free cloud calls across ALL users per day.
// OFF by default (0/unset) — costs are tiny until very high volume. Set the
// GLOBAL_DAILY_LIMIT env var in Vercel to activate once daily volume is large
// enough that runaway abuse could matter (~10k+/day).
const GLOBAL_DAILY_LIMIT = parseInt(process.env.GLOBAL_DAILY_LIMIT || '0', 10);
const COMPLETION_GLOBAL_DAILY_LIMIT = parseInt(process.env.COMPLETION_GLOBAL_DAILY_LIMIT || '0', 10);

// Premium Agent-mode requests on Claude Sonnet, metered per licence per
// calendar month (UTC). Counted per model request, not per task: one Agent-mode
// task is typically 4-5 requests, and at ~$0.04/request (Sonnet 5, $2/$10 per
// MTok, cached system prompt) 100 requests is a worst case of ~$4 of the $10
// Pro price. Trials get a smaller taste. Past the limit, requests silently use
// the normal Haiku path — never blocked.
const PREMIUM_MONTHLY_LIMITS = { pro: 100, team: 100, enterprise: 100, trial: 25 };
const PREMIUM_TTL = 35 * 24 * 60 * 60;
// Sonnet 5 thinks by default and thinking tokens count against max_tokens, so
// the agent loop's default 2048 would truncate real output.
// 16k leaves room for a whole file or deck after thinking. The real ceiling is time, not tokens: at ~60-80
// tokens/s a 120s function limit cut answers off near 8k, so vercel.json now allows 300s.
const SONNET_MIN_MAX_TOKENS = 16000;
// Effort bounds how long Sonnet thinks before it writes. The client may ask for less on tasks where
// something else does the checking (floor plans are validated in code); anything unrecognised is ignored.
const SONNET_EFFORTS = ['low', 'medium', 'high'];
// Longest silence accepted from an AI provider once its answer has started.
const PROVIDER_IDLE_MS = 90_000;
const MONITOR_TTL        = 8 * 24 * 60 * 60; // keep daily monitoring keys ~8 days

const hashIp = (ip) => createHash('sha256').update(ip).digest('hex').slice(0, 16);

export const config = { runtime: 'nodejs' }; // streaming needs Node runtime, not edge

// Bounds only the time to START an upstream answer. A bare AbortSignal.timeout()
// on the fetch also aborts the response BODY when it fires, so every streamed
// answer was cut off at 30s no matter how healthy it was — and a large answer
// (a detailed drawing, a multi-file edit) needs longer than that. Once headers
// arrive the timer is cleared and the total is bounded by the function's
// maxDuration (vercel.json) instead.
async function withConnectTimeout(ms, doFetch) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), ms);
    try {
        return await doFetch(ctrl.signal);
    } finally {
        clearTimeout(timer);
    }
}

// Who is over their completion limit today, as far as this server instance has seen. They get the limit check first,
// so running the model alongside the check can't be used to get free model calls after the limit.
const overLimit = { day: '', keys: new Set() };
function overLimitToday() {
    const day = new Date().toISOString().slice(0, 10);
    if (overLimit.day !== day) { overLimit.day = day; overLimit.keys.clear(); }
    return overLimit.keys;
}
const callerKeys = req => [
    `id:${req.body?.licenseKey || req.body?.sessionId || ''}`,
    `ip:${((req.headers['x-forwarded-for'] || '').split(',')[0] || 'anon').trim()}`
];

/**
 * Starts a tab completion on the FIM model straight away, while the licence and limit checks run. Those checks are
 * database trips; waiting for them first added 200ms or more to every suggestion. Nothing is sent to the user until
 * the checks pass, and the model call is cancelled if they don't.
 */
function startCompletion(req) {
    const { messages, isTabCompletion } = req.body ?? {};
    if (req.method !== 'POST' || isTabCompletion !== true || !Array.isArray(messages)) return null;
    const fim = fimConfig();
    const keys = callerKeys(req);
    if (!fim || !inRollout(keys[0] === 'id:' ? keys[1] : keys[0], fim.percent)) return null;
    const cursor = splitAtCursor(messages[messages.length - 1]?.content);
    if (!cursor) return null;

    const ctrl = new AbortController();
    const run = async () => {
        const started = Date.now();
        try {
            const { text } = await fimComplete(fim, cursor.prefix, cursor.suffix, { signal: ctrl.signal });
            return { text, ms: Date.now() - started };
        } catch (err) {
            return { err, ms: Date.now() - started };
        }
    };
    let result = keys.some(k => overLimitToday().has(k)) ? null : run();
    return { model: fim.model.split('/').pop(), result: () => (result ??= run()), cancel: () => ctrl.abort() };
}

export default async function handler(req, res) {
    const early = startCompletion(req);
    try {
        return await handleChat(req, res, early);
    } finally {
        early?.cancel(); // no effect once it has finished
    }
}

async function handleChat(req, res, early) {
    // Timing marks, logged once per request, to find where the time goes (completions feel slow).
    const t0 = Date.now();
    const marks = {};
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    if (req.method === 'OPTIONS') return res.status(200).end();
    if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

    if (!GEMINI_API_KEY) {
        return res.status(500).json({ error: 'Server misconfigured', code: 'NO_API_KEY' });
    }

    const { messages, sessionId: rawSession, authToken, licenseKey, templateId, templateLicenseKey, maxTokens: requestedMaxTokens = 2048, isTabCompletion, premium, agentTrial, effort: requestedEffort, streamProtocol } = req.body ?? {};
    const isCompletion = isTabCompletion === true;

    if (!Array.isArray(messages) || messages.length === 0) {
        return res.status(400).json({ error: 'messages required', code: 'BAD_REQUEST' });
    }

    const today = new Date().toISOString().slice(0, 10);
    const ip    = ((req.headers['x-forwarded-for'] || '').split(',')[0] || 'anon').trim();

    // ── Pro/Enterprise: fully unmetered, no quota checks at all ────────────────
    // Checked first and independently of identity — a valid active license on
    // either plan skips every limit below.
    let unmetered = false;
    let licensePlan = null;
    let customPremiumLimit = null; // set on gift licences, see scripts/gift-pro.js
    // A pasted key, or else the licence linked to the signed-in GitHub account (lib/licenseResolve.js).
    const normalizedLicenseKey = await resolveLicenseKey(redis, { licenseKey, authToken });
    if (normalizedLicenseKey) {
        try {
            const license = await redis.get(`license:${normalizedLicenseKey}`);
            if (isLicenseActive(license)) {
                unmetered = true;
                licensePlan = license.plan;
                if (Number.isInteger(license.premiumLimit) && license.premiumLimit > 0) customPremiumLimit = license.premiumLimit;
            }
        } catch (err) {
            console.error('License lookup error (chat):', err);
            // fail closed — treat as unlicensed rather than blocking the request
        }
    }

    // ── Premium (Sonnet) allowance ─────────────────────────────────────────────
    // Only the Agent-mode loop sends premium:true. Spoofing it can only spend
    // the caller's own monthly allowance, so it isn't a security boundary.
    const premiumLimit = customPremiumLimit ?? PREMIUM_MONTHLY_LIMITS[licensePlan] ?? 0;
    const premiumKey = normalizedLicenseKey ? `premium:${normalizedLicenseKey}:${new Date().toISOString().slice(0, 7)}` : null;
    let premiumReserved = false;
    let premiumRemaining = null;
    let sonnetBody = null, sonnetModels = SONNET_MODEL_CANDIDATES;
    const refusedKey = `sonnet-refused:${normalizedLicenseKey}`;
    if (unmetered && premium === true && isTabCompletion !== true && premiumLimit > 0 && anthropicConfigured()) {
        try {
            const [{ count, blocked }, refusedRecently] = await Promise.all([
                reserveSingleCounter(redis, premiumKey, premiumLimit, PREMIUM_TTL),
                redis.get(refusedKey).catch(() => null)
            ]);
            if (refusedRecently) sonnetModels = SONNET_AFTER_REFUSAL;
            premiumReserved = !blocked;
            premiumRemaining = blocked ? 0 : Math.max(0, premiumLimit - count);
        } catch (err) {
            console.error('Premium allowance error (chat):', err); // fall through to Haiku
        }
    }

    // ── Identity: GitHub-verified session preferred over legacy machine id ─────
    // A session token can only exist if api/auth-github.js independently
    // verified a real GitHub access token, so it can't be spoofed by sending an
    // arbitrary string the way the old plain sessionId could.
    const session = (!unmetered && authToken) ? verifySession(authToken) : null;

    if (!unmetered && !session && REQUIRE_AUTH) {
        return res.status(401).json({
            error: 'Sign in with GitHub to use Freebird\'s free cloud tier.',
            code:  'AUTH_REQUIRED'
        });
    }

    const identityKey = session
        ? `gh:${session.sub}`
        : ((rawSession && typeof rawSession === 'string') ? rawSession : ip);

    // ── Free-template Haiku eligibility ─────────────────────────────────────
    // The 3 free built-in templates hallucinate noticeably more on Gemini
    // Flash Lite than on Haiku, and they're exactly the showcase content the
    // paid Template Library pitch leans on — so a template-seeded message
    // (identified by templateId, never trusted for anything beyond routing)
    // gets a quality bump: unlimited for a valid Template Library subscriber,
    // else one free bonus run per identity per day, else the existing
    // Gemini-for-free-tier behavior, never blocked either way.
    let templateHaikuEligible = false;
    let templateBonusUsed = false;
    // How many free Haiku template runs/day this request qualifies for: 1 for the
    // 3 free templates, 2 for any template while the device is inside its 7-day
    // welcome window (lib/templateWelcome.js), 0 otherwise.
    const templateBonusLimit = (!unmetered && templateId && anthropicConfigured())
        ? await templateHaikuDailyLimit(redis, {
            templateId,
            machineId: rawSession,
            freeIds: FREE_TEMPLATE_IDS,
            allIds: TEMPLATE_CATALOG.map(t => t.id).concat(FREE_TEMPLATE_IDS)
        })
        : 0;
    if (templateBonusLimit > 0) {
        let hasTemplateAccess = false;
        const templateKey = (templateLicenseKey && typeof templateLicenseKey === 'string')
            ? templateLicenseKey.trim().toUpperCase()
            : normalizedLicenseKey; // a templates-only licence linked to the account
        if (templateKey) {
            try {
                const tLicense = await redis.get(`license:${templateKey}`);
                hasTemplateAccess = hasTemplateLibraryAccess(tLicense);
            } catch (err) {
                console.error('Template license lookup error (chat):', err);
            }
        }
        if (hasTemplateAccess) {
            templateHaikuEligible = true; // $3/mo subscriber — unlimited
        } else {
            const bonusKey = `template-haiku:${identityKey}:${today}`;
            const { blocked } = await reserveSingleCounter(redis, bonusKey, templateBonusLimit, QUOTA_TTL);
            if (!blocked) {
                templateHaikuEligible = true;
                templateBonusUsed = true;
            }
        }
    }

    // ── Free Agent-mode trial reservation ───────────────────────────────────
    // Spoofing agentTrial:true only buys the capped Haiku budget below, which
    // is the same thing the feature gives away on purpose.
    let agentTrialReserved = false;
    let agentTrialRemaining = null;
    let agentTrialKeys = null;
    if (!unmetered && agentTrial === true && !isCompletion) {
        if (!anthropicConfigured()) {
            return res.status(503).json({ error: 'Agent trial is temporarily unavailable.', code: 'AGENT_TRIAL_UNAVAILABLE' });
        }
        const trial = await reserveAgentTrial(redis, identityKey, hashIp(ip), today);
        if (trial.blocked) {
            return res.status(429).json(trial.code === 'AGENT_TRIAL_EXHAUSTED'
                ? { error: 'Free Agent-mode runs used up. Try Pro free for 7 days, or upgrade.', code: trial.code }
                : { error: 'Too many free Agent-mode requests from this network today. Try again tomorrow.', code: trial.code });
        }
        agentTrialReserved = true;
        agentTrialRemaining = trial.remaining;
        agentTrialKeys = trial.keys;
    }

    // ── Quota (two layers: identity + IP) ───────────────────────────────────
    // ATOMIC reserve-then-refund, not check-then-increment — see
    // backend/lib/quota.js for the full race-condition rationale (this is
    // exactly how users ended up with a quota reading of 21 instead of
    // capping at 20).
    const quotaKeys = quotaKeysFor(identityKey, ip, today, isCompletion ? 'completion' : 'chat');
    const dailyLimit = isCompletion ? COMPLETION_DAILY_LIMIT : DAILY_LIMIT;
    const ipDailyLimit = isCompletion ? COMPLETION_IP_DAILY_LIMIT : IP_DAILY_LIMIT;
    let sessionUsed = 0, ipUsed = 0;
    marks.beforeQuota = Date.now() - t0;

    // Unique-IP monitoring. Runs alongside the limit check and the AI call (awaited at the end), so it never adds a
    // database round trip of its own.
    let monitoring = Promise.resolve();
    if (!unmetered && !agentTrialReserved) {
        const p = redis.pipeline();
        p.sadd(`monitor:ips:${today}`, hashIp(ip));
        p.expire(`monitor:ips:${today}`, MONITOR_TTL);
        monitoring = p.exec().catch(() => {});
    }
    if (!unmetered && !agentTrialReserved) {
        const result = await reserveQuota(redis, quotaKeys, {
            dailyLimit,
            ipDailyLimit,
            globalDailyLimit: isCompletion ? COMPLETION_GLOBAL_DAILY_LIMIT : GLOBAL_DAILY_LIMIT,
            quotaTtl: QUOTA_TTL,
            monitorTtl: MONITOR_TTL
        });
        sessionUsed = result.sessionUsed;
        ipUsed = result.ipUsed;

        if (result.blocked && result.blockReason === 'GLOBAL_CAPACITY') {
            return res.status(503).json({
                error: 'Free tier is temporarily at capacity. Please try again later or upgrade to Pro.',
                code:  'GLOBAL_CAPACITY'
            });
        }
        if (result.blocked) {
            if (isCompletion) callerKeys(req).forEach(k => overLimitToday().add(k));
            // Distinct code for completions: clients treat QUOTA_EXCEEDED as
            // "chat quota is 0" and gate chat features on it (extension.ts),
            // which would wrongly lock chat once completions run out.
            return res.status(429).json(isCompletion
                ? {
                    error: 'Daily tab-completion limit reached. Upgrade to Pro for 200 a day.',
                    code:  'COMPLETION_QUOTA_EXCEEDED',
                    limit: COMPLETION_DAILY_LIMIT
                }
                : {
                    error: 'Daily cloud edit limit reached. Upgrade to Pro for unlimited access.',
                    code:  'QUOTA_EXCEEDED',
                    limit: DAILY_LIMIT
                });
        }
    }

    // Paid completions skip the free bucket, but get their own per-license ceiling.
    if (unmetered && isCompletion && normalizedLicenseKey) {
        const { blocked } = await reserveSingleCounter(
            redis,
            `completion:pro:${normalizedLicenseKey}:${today}`,
            PRO_COMPLETION_DAILY_LIMIT,
            QUOTA_TTL
        );
        if (blocked) {
            overLimitToday().add(callerKeys(req)[0]);
            return res.status(429).json({
                error: `Pro tab-completion limit of ${PRO_COMPLETION_DAILY_LIMIT} reached for today. Completions resume tomorrow, or switch to Ollama for unlimited local completions.`,
                code:  'PRO_COMPLETION_LIMIT',
                limit: PRO_COMPLETION_DAILY_LIMIT
            });
        }
    }

    const maxTokens = isCompletion
        ? Math.min(Number(requestedMaxTokens) || COMPLETION_MAX_TOKENS, COMPLETION_MAX_TOKENS)
        : agentTrialReserved
        ? Math.min(Number(requestedMaxTokens) || AGENT_TRIAL_MAX_TOKENS, AGENT_TRIAL_MAX_TOKENS)
        : requestedMaxTokens;

    // ── Build provider request(s) ────────────────────────────────────────────
    // NOTE: quota is only incremented AFTER a successful response so users
    // are never charged for failed requests.
    //
    // Pro/Enterprise/trial (unmetered) traffic is routed to Claude Haiku 5.5 —
    // cheaper and higher quality for coding than Gemini 3.6 Flash. Free tier
    // stays on Gemini. Both request bodies are built unconditionally (cheap)
    // so Gemini is ready as an immediate fallback if Anthropic is unreachable
    // or misconfigured — a paying user should never see a hard failure just
    // because one upstream provider is down.
    const systemParts = [];
    const geminiContents = [];
    const anthropicMessages = [];

    for (const msg of messages) {
        if (msg.role === 'system') {
            systemParts.push(msg.content);
        } else {
            const textOnly = textOnlyContent(msg.content);

            geminiContents.push({
                role: msg.role === 'assistant' ? 'model' : 'user',
                parts: [{ text: textOnly }]
            });
            anthropicMessages.push({
                role: msg.role === 'assistant' ? 'assistant' : 'user',
                content: msg.content // string or content-block array — passed through unchanged
            });
        }
    }

    const geminiBody = {
        contents: geminiContents,
        generationConfig: {
            maxOutputTokens: maxTokens + (isCompletion ? 0 : GEMINI_THINKING_HEADROOM),
            temperature: 0.2,
        },
        ...(systemParts.length > 0 && {
            systemInstruction: { parts: systemParts.map(text => ({ text })) }
        })
    };

    // The system prompt is cached as one block: it is identical across the steps of an Agent-mode turn.
    const anthropicBody = haikuBody({
        maxTokens,
        messages: isCompletion ? anthropicMessages : cacheConversation(anthropicMessages),
        wantedMore: premium === true,
        system: systemParts.length > 0
            ? [{ type: 'text', text: systemParts.join('\n\n'), cache_control: { type: 'ephemeral' } }]
            : undefined
    });

    // OpenAI-compatible shape — system prompt is just another message in the
    // array (unlike Anthropic's separate top-level `system` field), placed first.
    //
    // ── Stream provider response back to extension ──────────────────────────
    let reply = null;
    try {
        let upstream, modelUsed, provider;

        if (premiumReserved) {
            // Separate body: Sonnet rejects `temperature`, and effort bounds
            // how much it spends thinking (thinking is on by default).
            const effort = SONNET_EFFORTS.includes(requestedEffort) ? requestedEffort : 'medium';
            sonnetBody = {
                max_tokens: Math.max(Number(maxTokens) || 0, SONNET_MIN_MAX_TOKENS),
                stream: true,
                output_config: { effort },
                // Each step resends the whole conversation, so cache it for the next one. A change of effort
                // discards that cache, and only the first step of a run asks for more than 'low'.
                messages: effort === 'low' ? cacheConversation(anthropicMessages) : anthropicMessages,
                ...(anthropicBody.system && { system: anthropicBody.system })
            };
            try {
                const result = await withConnectTimeout(90_000, signal => fetchAnthropicWithFallback(sonnetBody, { signal }, sonnetModels));
                if (result.response.ok) {
                    upstream = result.response;
                    modelUsed = result.modelUsed;
                    provider = 'anthropic';
                } else {
                    console.error('Sonnet error, falling back to Haiku:', result.response.status, await result.response.text().catch(() => ''));
                }
            } catch (err) {
                console.error('Sonnet request failed, falling back to Haiku:', err);
            }
            if (!upstream) {
                // Don't charge the allowance for a request Sonnet didn't serve.
                await redis.decr(premiumKey).catch(() => {});
                premiumRemaining = premiumRemaining === null ? null : premiumRemaining + 1;
            }
        }

        // Completions stay off Haiku even for paid users: they're the most frequent
        // request type, and Gemini is the right cost and speed for them.
        if (!upstream && ((unmetered && !isCompletion) || templateHaikuEligible || agentTrialReserved) && anthropicConfigured()) {
            try {
                const result = await withConnectTimeout(30_000, signal => fetchAnthropicWithFallback(anthropicBody, { signal }));
                if (result.response.ok) {
                    upstream = result.response;
                    modelUsed = result.modelUsed;
                    provider = 'anthropic';
                } else {
                    console.error('Anthropic error, falling back to Gemini:', result.response.status, await result.response.text().catch(() => ''));
                }
            } catch (err) {
                console.error('Anthropic request failed, falling back to Gemini:', err);
            }
        }

        marks.beforeUpstream = Date.now() - t0;
        // Tab completions on a fill-in-the-middle model, for the share of users in the rollout (off by default).
        // Any failure or slow answer falls through to Gemini below.
        if (early) {
            const { text, err, ms } = await early.result();
            marks.model = ms;
            if (!err) {
                // Wrapped as a one-event stream so everything after this point stays the same.
                upstream = new Response(`data: ${JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }] })}\n\n`);
                modelUsed = early.model;
                provider = 'fim';
            } else {
                console.error('FIM completion failed, using Gemini:', err?.name === 'TimeoutError' ? 'timeout' : err?.message);
            }
        }
        if (!upstream) {
            const result = await withConnectTimeout(30_000, signal => fetchGeminiWithFallback(
                'streamGenerateContent',
                geminiBody,
                { signal },
                unmetered && !isCompletion ? PRO_GEMINI_MODEL_CANDIDATES : undefined
            ));
            upstream = result.response;
            modelUsed = result.modelUsed;
            provider = 'gemini';
        }

        if (!upstream.ok) {
            const errText = await upstream.text().catch(() => upstream.statusText);
            console.error(`${provider} error:`, upstream.status, errText);
            // never charge for a failed upstream request
            if (agentTrialReserved) await refundAgentTrial(redis, agentTrialKeys);
            else if (!unmetered) await refundQuota(redis, quotaKeys);
            return res.status(502).json({
                error: 'AI provider error',
                code:  'UPSTREAM_ERROR',
                status: upstream.status
            });
        }

        // Stream as plain text — extension reads line by line
        res.setHeader('Content-Type', 'text/plain; charset=utf-8');
        res.setHeader('Transfer-Encoding', 'chunked');
        res.setHeader('X-Model-Used', modelUsed); // helps spot a fallback engaging in the wild
        if (templateBonusUsed) {
            res.setHeader('X-Template-Bonus-Used', 'true'); // tells the extension to show the one-time upsell nudge
        }

        if (unmetered) {
            res.setHeader('X-Quota-Unmetered', 'true');
            if (premiumRemaining !== null) {
                res.setHeader('X-Premium-Remaining', String(premiumRemaining));
                res.setHeader('X-Premium-Limit', String(premiumLimit));
            }
        } else if (agentTrialReserved) {
            // Deliberately NOT the X-Quota-* headers: installed clients write
            // those into the cached chat quota, and this request never touched it.
            res.setHeader('X-Agent-Trial-Requests-Remaining', String(agentTrialRemaining));
        } else {
            // sessionUsed/ipUsed are already POST-increment (this request included)
            const remaining = Math.max(0, Math.min(
                dailyLimit - sessionUsed,
                ipDailyLimit - ipUsed
            ));
            if (isCompletion) {
                // Separate header on purpose — installed clients write
                // X-Quota-Remaining into their cached chat counter.
                res.setHeader('X-Completion-Quota-Remaining', String(remaining));
            } else {
                res.setHeader('X-Quota-Used',      String(sessionUsed));
                res.setHeader('X-Quota-Remaining', String(remaining));
            }
        }

        marks.upstreamHeaders = Date.now() - t0;
        // Where a completion's time went, in ms: checks (database) and model overlap, so total is less than their sum.
        if (isCompletion) {
            res.setHeader('Server-Timing', `checks;dur=${marks.beforeUpstream}, model;dur=${marks.model ?? marks.upstreamHeaders - marks.beforeUpstream}, total;dur=${marks.upstreamHeaders}`);
        }
        let reader   = upstream.body.getReader();
        let splitter = createLineSplitter(); // see lib/sseLines.js for why chunks aren't parsed in isolation

        // SSE lines look like: "data: {...}\n\n".
        // Anthropic token usage (incl. prompt-cache reads/writes) rides on the
        // message_start / message_delta events — collected here, recorded below.
        let usageTracker = createUsageTracker();
        const usages = [{ tracker: usageTracker, model: modelUsed }];

        reply = createReplyStream(res, streamProtocol === 2);
        let providerFailed = false, sawMessageStop = false, clientGone = false, refused = false, wroteText = false;
        // The user pressed Stop or closed the window: stop paying for an answer nobody will read.
        res.on?.('close', () => {
            if (res.writableFinished) return;
            clientGone = true;
            reader.cancel().catch(() => {});
        });

        const handleLine = (line) => {
            const trimmed = line.trim();
            if (!trimmed.startsWith('data:')) return;
            const jsonStr = trimmed.slice(5).trim();
            if (jsonStr === '[DONE]') return;
            try {
                const parsed = JSON.parse(jsonStr);
                if (provider === 'anthropic') usageTracker.consume(parsed);
                // Providers report a mid-answer failure (e.g. overloaded) as an event, not as an HTTP status.
                if (parsed?.type === 'error' || parsed?.error) {
                    providerFailed = true;
                    console.error(`${provider} failed mid-answer:`, parsed.error?.type ?? parsed.error?.status ?? 'unknown');
                    return;
                }
                if (parsed?.type === 'message_stop') sawMessageStop = true;
                if (parsed?.type === 'message_delta' && parsed.delta?.stop_reason === 'refusal') refused = true;
                // Gemini: all non-thought parts of candidates[0].content (see lib/geminiText.js)
                // Anthropic: content_block_delta events carry delta.text
                const text = provider === 'anthropic'
                    ? (parsed?.type === 'content_block_delta' ? parsed?.delta?.text : undefined)
                    : geminiChunkText(parsed);
                if (text) { wroteText = true; reply.write(text); }
            } catch { /* skip malformed SSE lines */ }
        };

        const readAnswer = async () => {
            while (true) {
                const { done, value } = await readWithIdleLimit(reader, PROVIDER_IDLE_MS);
                if (done) break;
                splitter.push(value).forEach(handleLine);
            }
            splitter.flush().forEach(handleLine);
        };

        try {
            await readAnswer();
            if (refused && priceFamily(modelUsed) === 'sonnet-5-6' && !clientGone) {
                console.warn('Sonnet 5.6 refused a request, using Sonnet 5 for the next hour');
                await redis.set(refusedKey, 1, { ex: REFUSAL_STICKY_SECONDS }).catch(() => {});
                if (wroteText) {
                    providerFailed = true; // the extension sends the step again, and it goes to Sonnet 5
                } else {
                    const retry = await withConnectTimeout(90_000, signal => fetchAnthropicWithFallback(sonnetBody, { signal }, SONNET_AFTER_REFUSAL));
                    if (!retry.response.ok) throw new Error(`Sonnet 5 returned ${retry.response.status} after a refusal`);
                    modelUsed = retry.modelUsed;
                    reader = retry.response.body.getReader();
                    splitter = createLineSplitter();
                    usageTracker = createUsageTracker();
                    usages.push({ tracker: usageTracker, model: modelUsed });
                    sawMessageStop = false;
                    await readAnswer();
                }
            }
            if (refused && priceFamily(modelUsed) === 'haiku-5-5' && !wroteText && !clientGone) {
                const retry = await withConnectTimeout(30_000, signal => fetchAnthropicWithFallback(asHaiku45(anthropicBody), { signal }, HAIKU_AFTER_REFUSAL));
                if (!retry.response.ok) throw new Error(`Haiku 4.5 returned ${retry.response.status} after a refusal`);
                modelUsed = retry.modelUsed;
                reader = retry.response.body.getReader();
                splitter = createLineSplitter();
                usageTracker = createUsageTracker();
                usages.push({ tracker: usageTracker, model: modelUsed });
                sawMessageStop = false;
                await readAnswer();
            }
            // Anthropic always closes an answer with message_stop. Without it, the answer was cut off.
            if (provider === 'anthropic' && !sawMessageStop) providerFailed = true;
        } catch (err) {
            providerFailed = true;
            reader.cancel().catch(() => {});
            console.error(`${provider} stream broke mid-answer:`, err?.message ?? err);
        }

        // "Failed requests are never charged" now covers answers lost partway too, for clients that retry them.
        // Older clients can't tell the answer was cut off, so nothing changes for them.
        if (providerFailed && !clientGone && streamProtocol === 2) {
            if (premiumReserved && modelFamily(modelUsed) === 'sonnet') await redis.decr(premiumKey).catch(() => {});
            else if (agentTrialReserved) await refundAgentTrial(redis, agentTrialKeys).catch(() => {});
            else if (!unmetered) await refundQuota(redis, quotaKeys).catch(() => {});
        }

        // Awaited before res.end(): on a serverless runtime, work started after
        // the response closes can be frozen mid-flight. recordUsage never throws.
        if (provider === 'anthropic') {
            await Promise.all(usages.map(({ tracker, model }) => recordUsage(redis, today, tracker.snapshot(), {
                audience: usageAudience({ agentTrialReserved, unmetered, licensePlan, templateHaikuEligible, premiumReserved }),
                kind:     isCompletion ? 'completion' : 'chat',
                family:   priceFamily(model)
            })));
        }

        await monitoring;
        marks.total = Date.now() - t0;
        console.log("chat-timing", JSON.stringify({ isCompletion, provider, failed: providerFailed, ...marks }));
        reply.end(!providerFailed);
    } catch (err) {
        console.error('Chat handler error:', err);
        if (!res.headersSent) {
            res.status(500).json({ error: 'Internal error', code: 'SERVER_ERROR' });
        } else if (reply) {
            reply.end(false);
        } else {
            res.end();
        }
    }
}
