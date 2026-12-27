// backend/api/templates.js — gated catalog for the paid template library.
// Mirrors validate.js's CORS/POST/key-format conventions. Accepts either or
// both of licenseKey (Pro/Enterprise/Team/trial — bundles template access)
// and templateLicenseKey (a standalone templates-only purchase); either one
// being entitled unlocks the catalog. locked/prompt are computed here from
// the server-side license lookup only — never trust a client-sent flag.

import { Redis } from '@upstash/redis';
import { hasTemplateLibraryAccess } from '../lib/license.js';
import { TEMPLATE_CATALOG } from '../lib/templateCatalog.js';
import { loadTemplatePrompts } from '../lib/templatePrompts.js';
import { getWelcomeEndsAt } from '../lib/templateWelcome.js';
import { resolveLicenseKey } from '../lib/licenseResolve.js';

const redis = Redis.fromEnv();

const ALLOWED_ORIGINS = [
    'https://ten-labs.com.au',
    'vscode-webview://'  // VS Code webview origin
];

const KEY_FORMAT = /^(FBT?|OP)-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/;

export default async function handler(req, res) {
    const origin = req.headers['origin'] || '';
    const allowed = ALLOWED_ORIGINS.some(o => origin.startsWith(o));

    if (origin && !allowed) {
        return res.status(403).json({ error: 'Forbidden' });
    }

    res.setHeader('Access-Control-Allow-Origin', allowed ? origin : '');
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    if (req.method === 'OPTIONS') return res.status(200).end();
    if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

    const { licenseKey, templateLicenseKey, machineId, installedAt, authToken } = req.body ?? {};

    // Licence linked to the signed-in GitHub account, when no key was pasted.
    const linkedKey = await resolveLicenseKey(redis, { licenseKey: null, authToken });

    let entitled = false;
    for (const raw of [licenseKey, templateLicenseKey, linkedKey]) {
        if (entitled) break;
        if (!raw || typeof raw !== 'string') continue;

        const normalised = raw.trim().toUpperCase();
        if (!KEY_FORMAT.test(normalised)) continue;

        try {
            const license = await redis.get(`license:${normalised}`);
            if (hasTemplateLibraryAccess(license)) entitled = true;
        } catch (err) {
            console.error('Redis error during template entitlement check:', err);
            // Skip this key rather than failing the whole request — the other
            // key (if any) still gets a fair check, and an unentitled result
            // just shows the catalog as locked, same as any unentitled user.
        }
    }

    // Welcome window: every device gets the whole library free for its first
    // 7 days (see lib/templateWelcome.js). Only consulted when not already
    // entitled, and a Redis failure just means the normal locked catalog.
    let welcomeEndsAt = null;
    if (!entitled) {
        try {
            welcomeEndsAt = await getWelcomeEndsAt(redis, machineId, installedAt);
        } catch (err) {
            console.error('Redis error during template welcome-window check:', err);
        }
    }
    const unlocked = entitled || welcomeEndsAt !== null;

    // Temporary: copies the prompts into Redis on first use. Removed, along with
    // the text in templateCatalog.js, once the live store is confirmed.
    const seed = Object.fromEntries(TEMPLATE_CATALOG.filter(t => t.prompt).map(t => [t.id, t.prompt]));

    // Loaded for locked callers too, so the header below reports the store's
    // health without needing a licence. The text itself is never sent to them.
    let prompts = null;
    try {
        prompts = await loadTemplatePrompts(redis, seed);
    } catch (err) {
        console.error('Template prompts unavailable:', err);
    }
    res.setHeader('X-Template-Prompts', String(prompts ? TEMPLATE_CATALOG.filter(t => prompts[t.id]).length : 0));

    // An error status makes the extension keep using its last good copy. A 200
    // without prompts would overwrite that copy with nothing.
    if (unlocked && !prompts) return res.status(503).json({ error: 'Templates are temporarily unavailable' });

    const templates = TEMPLATE_CATALOG
        .filter(t => !unlocked || prompts[t.id])
        .map(({ prompt: _omit, ...meta }) =>
            unlocked ? { ...meta, locked: false, prompt: prompts[meta.id] } : { ...meta, locked: true }
        );

    // welcomeEndsAt lets the client show the countdown and, importantly, stop
    // serving its cached unlocked prompts the moment the window closes.
    return res.status(200).json({ templates, welcomeEndsAt });
}
