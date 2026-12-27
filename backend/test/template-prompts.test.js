// backend/test/template-prompts.test.js — paid prompts come from Redis, and an outage never wipes a user's copy.
Object.assign(process.env, { UPSTASH_REDIS_REST_URL: 'https://fake.upstash.io', UPSTASH_REDIS_REST_TOKEN: 't' });
const { loadTemplatePrompts, resetTemplatePromptCache, PROMPTS_KEY } = await import('../lib/templatePrompts.js');
let passed = 0, failed = 0;
const check = (label, ok) => { ok ? passed++ : failed++; console.log(`${ok ? 'PASS' : 'FAIL'} — ${label}`); };
const fake = (init = {}) => {
    const data = { ...init };
    return { data, down: false, reads: 0,
        async get(k) { this.reads++; if (this.down) throw new Error('down'); return data[k] ?? null; },
        async set(k, v, o) { if (this.down) throw new Error('down'); if (o?.nx && k in data) return null; data[k] = v; return 'OK'; } };
};
const throws = async f => { try { await f(); return false; } catch { return true; } };

let r = fake({ [PROMPTS_KEY]: { a: 'edited' } });
check('prompts are read from the store', (await loadTemplatePrompts(r)).a === 'edited');
const reads = r.reads; await loadTemplatePrompts(r);
check('cached between requests', r.reads === reads);
r.down = true;
check('an outage reuses the last good copy', (await loadTemplatePrompts(r, Date.now() + 3_600_000)).a === 'edited');
resetTemplatePromptCache();
check('an outage with no copy throws', await throws(() => loadTemplatePrompts(r)));
check('an empty store throws', await throws(() => loadTemplatePrompts(fake())));

// The real endpoint.
const { TEMPLATE_CATALOG } = await import('../lib/templateCatalog.js');
check('no prompt text in this public repository', TEMPLATE_CATALOG.length === 35 && TEMPLATE_CATALOG.every(t => !('prompt' in t)));
const texts = Object.fromEntries(TEMPLATE_CATALOG.map(t => [t.id, `Text for ${t.id}. `.repeat(20)]));
const store = new Map([[PROMPTS_KEY, texts], ['license:FB-AAAA-AAAA-AAAA-AAAA', { status: 'active', plan: 'pro' }]]);
let down = false;
globalThis.fetch = async (url, opts) => {
    const body = JSON.parse(opts.body), many = Array.isArray(body[0]);
    const run = ([op, k, v, ...o]) => {
        if (down && k === PROMPTS_KEY) return { error: 'down' };
        if (op === 'set') { if (!(o.includes('nx') && store.has(k))) store.set(k, JSON.parse(v)); return { result: 'T0s=' }; }
        return { result: store.has(k) ? Buffer.from(JSON.stringify(store.get(k))).toString('base64') : null };
    };
    return new Response(JSON.stringify(many ? body.map(run) : run(body)));
};
const { default: handler } = await import('../api/templates.js');
const call = async licenseKey => {
    const out = { status: 200, headers: {} };
    const res = { setHeader(k, v) { out.headers[k] = v; }, status(c) { out.status = c; return this; }, json(b) { out.body = b; return this; }, end() {} };
    await handler({ method: 'POST', headers: {}, body: { licenseKey } }, res);
    return out;
};
const err = console.error; console.error = () => {};
let a = await call();
check('no licence: all 35 names, locked, no text', a.body.templates.length === 35 && a.body.templates.every(t => t.locked && !t.prompt));
check('no licence: health header says 35 stored', a.headers['X-Template-Prompts'] === '35');
a = await call('FB-AAAA-AAAA-AAAA-AAAA');
check('Pro: all 35 unlocked with text', a.body.templates.length === 35 && a.body.templates.every(t => !t.locked && t.prompt.length > 200));
check('Pro: text is the stored text', a.body.templates.every(t => t.prompt === store.get(PROMPTS_KEY)[t.id]));
down = true; resetTemplatePromptCache(); a = await call('FB-AAAA-AAAA-AAAA-AAAA');
check('Pro during an outage: 503, so the extension keeps its saved copy', a.status === 503);
a = await call();
check('no licence during an outage: names still listed', a.status === 200 && a.body.templates.length === 35 && a.headers['X-Template-Prompts'] === '0');
console.error = err;
console.log(`\n${passed}/${passed + failed} checks passed`);
process.exit(failed ? 1 : 0);
