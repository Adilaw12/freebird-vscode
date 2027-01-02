import { Redis } from '@upstash/redis';
import { recordTrialSignals } from '../lib/trialEligibility.js';

const redis = Redis.fromEnv();

// Accept batched telemetry events from the VS Code extension.
// Each event is a lightweight counter increment — no PII, no code content.
//
// Payload: { events: [{ name, detail?, count, ts }], meta: { version, platform, backend, sessionId, machineId } }
// `detail` is an optional bounded classifier the client attaches to some
// events (an error code, a tool action name) — never raw error messages,
// tool output, or file paths.
//
// Storage layout in Redis:
//   telemetry:daily:{YYYY-MM-DD}          hash  — event name → total count for the day
//   telemetry:backends:{YYYY-MM-DD}       hash  — backend name → count of sessions using it
//   telemetry:platforms:{YYYY-MM-DD}      hash  — platform → count
//   telemetry:versions:{YYYY-MM-DD}       hash  — extension version → count
//   telemetry:countries:{YYYY-MM-DD}      hash  — country code → count of sessions from it
//   telemetry:ollamaFallbackVersions:{YYYY-MM-DD} hash — extension version → count of
//                                          ollama_fallback events from that version, so a
//                                          future spike can be attributed without manually
//                                          cross-referencing telemetry:daily and telemetry:versions
//   telemetry:eventDetails:{YYYY-MM-DD}   hash  — "eventName:detail" → count, for any event
//                                          sent with a detail (e.g. "api_error:AUTH_REQUIRED",
//                                          "tool_error:write_file") — lets a spike be attributed
//                                          to a specific cause instead of just a raw timestamp
//                                          in telemetry:errors
//   telemetry:countryFunnel:{YYYY-MM-DD}  hash  — "country:eventName" → count, for the
//                                          checkout-funnel events only (quota_wall_shown,
//                                          upgrade_clicked; pro_subscribed is written here too,
//                                          from backend/api/webhook.js). Lets a country's
//                                          click-to-paid ratio be compared against the norm —
//                                          the closest proxy available for "is Stripe itself
//                                          the blocker" without a custom Checkout Session flow,
//                                          since a Payment Link never reports back to us if the
//                                          customer's card/country is declined mid-checkout.
//   telemetry:errors:{YYYY-MM-DD}         list  — error event names + detail (capped)
//   telemetry:session:{sessionId}         string — "1", TTL 1 hour (dedup)
//   telemetry:machines:{YYYY-MM-DD}       set   — unique machineIds seen that day

// ollama_fallback deliberately excluded — it's a normal, expected routing
// event (quota exhausted → try Ollama → fall back to cloud), not a failure.
// Classifying it as an error made the dashboard look alarming when it was
// actually a sign of real usage.
const ERROR_EVENTS = new Set([
    'api_error', 'ollama_not_reachable',
    'commit_failed', 'push_failed', 'tool_error'
]);

// The checkout-funnel steps worth breaking down by country: the two client-side
// steps that bear on "did Stripe availability cost us", plus the free
// Agent-mode trial steps (agent_trial_started -> agent_trial_exhausted_shown is
// the point where the upgrade prompt lands). trial_started and pro_subscribed
// are written to the same hash server-side (api/start-trial.js, api/webhook.js).
// Kept to a small allowlist (not every event) so this hash stays bounded —
// countries × all ~40 event names would grow unbounded for no benefit.
const FUNNEL_EVENTS = new Set([
    'quota_wall_shown',
    'upgrade_clicked',
    'agent_trial_started',
    'agent_trial_completed',
    'agent_trial_exhausted_shown'
]);

// Steps reported by the upgrade page on ten-labs.com.au. It sends one event per
// request as text/plain (so sendBeacon needs no CORS preflight). Stored with a
// web_ prefix so they never mix with the extension's own events.
const WEB_EVENTS = new Set([
    'page_view', 'upgrade_click', 'checkout_started',
    'checkout_payment_failed', 'checkout_error', 'checkout_completed'
]);
const WEB_ORIGINS = new Set(['https://ten-labs.com.au', 'https://www.ten-labs.com.au']);
const WEB_PLANS = new Set(['pro', 'pro-annual', 'templates', 'team']);

async function countWebEvent(req, res) {
    let body;
    try { body = JSON.parse(req.body); } catch { body = null; }
    if (!WEB_ORIGINS.has(req.headers.origin) || !WEB_EVENTS.has(body?.event)) {
        return res.status(400).json({ error: 'Unknown event' });
    }
    const today = new Date().toISOString().slice(0, 10);
    const name = `web_${body.event}`;
    const country = String(req.headers['x-vercel-ip-country'] || '??').slice(0, 4);
    const plan = WEB_PLANS.has(body.plan) ? body.plan : 'unknown';
    try {
        const pipeline = redis.pipeline();
        const counters = [
            [`telemetry:daily:${today}`, name],
            [`telemetry:eventDetails:${today}`, `${name}:${plan}`],
            [`telemetry:countryFunnel:${today}`, `${country}:${name}`]
        ];
        for (const [key, field] of counters) {
            pipeline.hincrby(key, field, 1);
            pipeline.expire(key, 90 * 24 * 60 * 60);
        }
        await pipeline.exec();
    } catch (err) {
        console.error('Web funnel error:', err);
    }
    return res.status(200).json({ ok: true });
}

export default async function handler(req, res) {
    // No CORS restriction — extension calls don't send Origin
    res.setHeader('Access-Control-Allow-Origin', '');
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    if (req.method === 'OPTIONS') return res.status(200).end();
    if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

    if (typeof req.body === 'string') return countWebEvent(req, res);

    const { events, meta } = req.body ?? {};

    if (!Array.isArray(events) || events.length === 0) {
        return res.status(400).json({ error: 'No events' });
    }
    if (events.length > 100) {
        return res.status(400).json({ error: 'Too many events (max 100)' });
    }

    const today = new Date().toISOString().slice(0, 10);
    const dailyKey = `telemetry:daily:${today}`;
    const backendsKey = `telemetry:backends:${today}`;
    const platformsKey = `telemetry:platforms:${today}`;
    const versionsKey = `telemetry:versions:${today}`;
    const countriesKey = `telemetry:countries:${today}`;
    const ollamaFallbackVersionsKey = `telemetry:ollamaFallbackVersions:${today}`;
    const eventDetailsKey = `telemetry:eventDetails:${today}`;
    const countryFunnelKey = `telemetry:countryFunnel:${today}`;
    const errorsKey = `telemetry:errors:${today}`;

    // Country from Vercel's own edge network — set automatically per request,
    // not client-reported, so it can't be spoofed the way a client-supplied
    // country field could. Same header used (and since reverted) for PPP
    // pricing; here it's purely observational, no pricing impact.
    const rawCountry = req.headers['x-vercel-ip-country'];
    const country = (Array.isArray(rawCountry) ? rawCountry[0] : rawCountry) || null;

    try {
        const pipeline = redis.pipeline();

        // Aggregate event counts
        for (const evt of events) {
            const name = String(evt.name ?? '').slice(0, 64);
            const count = Math.min(Math.max(parseInt(evt.count, 10) || 1, 1), 1000);
            if (!name) continue;

            const detail = evt.detail ? String(evt.detail).slice(0, 48) : '';

            pipeline.hincrby(dailyKey, name, count);

            if (name === 'ollama_fallback') {
                const version = String(meta?.version ?? 'unknown').slice(0, 16);
                pipeline.hincrby(ollamaFallbackVersionsKey, version, count);
            }

            if (detail) {
                pipeline.hincrby(eventDetailsKey, `${name}:${detail}`, count);
            }

            if (country && FUNNEL_EVENTS.has(name)) {
                pipeline.hincrby(countryFunnelKey, `${country.slice(0, 4)}:${name}`, count);
            }

            if (ERROR_EVENTS.has(name)) {
                pipeline.lpush(errorsKey, `${name}${detail ? ':' + detail : ''}:${count}:${Date.now()}`);
            }
        }

        // Track metadata dimensions (deduplicated per session)
        const sessionId = meta?.sessionId;
        if (sessionId) {
            const sessionKey = `telemetry:session:${String(sessionId).slice(0, 48)}`;
            const isNew = await redis.set(sessionKey, '1', { nx: true, ex: 3600 });

            if (isNew) {
                // First flush from this session — count dimensions once
                if (meta.backend) pipeline.hincrby(backendsKey, String(meta.backend).slice(0, 32), 1);
                if (meta.platform) pipeline.hincrby(platformsKey, String(meta.platform).slice(0, 32), 1);
                if (meta.version) pipeline.hincrby(versionsKey, String(meta.version).slice(0, 16), 1);
                if (country) pipeline.hincrby(countriesKey, country.slice(0, 4), 1);

                pipeline.hincrby(dailyKey, '_unique_sessions', 1);
            }
        }

        // Track unique machines per day (deduped via a daily Redis set).
        // machineId is stable across restarts, so this counts real users —
        // not relaunches, which inflate the per-session metric above.
        const machineId = meta?.machineId;
        if (machineId) {
            const machinesKey = `telemetry:machines:${today}`;
            const added = await redis.sadd(machinesKey, String(machineId).slice(0, 48));
            pipeline.expire(machinesKey, 90 * 24 * 60 * 60);
            recordTrialSignals(pipeline, machineId, events);
            if (added) pipeline.hincrby(dailyKey, '_unique_machines', 1);
        }

        // Expire all daily keys after 90 days
        const TTL = 90 * 24 * 60 * 60;
        pipeline.expire(dailyKey, TTL);
        pipeline.expire(backendsKey, TTL);
        pipeline.expire(platformsKey, TTL);
        pipeline.expire(versionsKey, TTL);
        pipeline.expire(countriesKey, TTL);
        pipeline.expire(ollamaFallbackVersionsKey, TTL);
        pipeline.expire(eventDetailsKey, TTL);
        pipeline.expire(countryFunnelKey, TTL);
        pipeline.expire(errorsKey, TTL);

        // Cap error list
        pipeline.ltrim(errorsKey, 0, 499);

        await pipeline.exec();

        return res.status(200).json({ ok: true });
    } catch (err) {
        console.error('Telemetry ingest error:', err);
        return res.status(200).json({ ok: true }); // Don't fail the client
    }
}
