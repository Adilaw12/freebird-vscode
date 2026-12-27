// backend/test/gift-license.test.js — a gifted licence works, has its own Sonnet limit, and ends on time.
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { isLicenseActive } from '../lib/license.js';
Object.assign(process.env, { GEMINI_API_KEY: 'g', ANTHROPIC_API_KEY: 'a', UPSTASH_REDIS_REST_URL: 'https://fake.upstash.io', UPSTASH_REDIS_REST_TOKEN: 't' });
let passed = 0, failed = 0;
const check = (label, ok) => { ok ? passed++ : failed++; console.log(`${ok ? 'PASS' : 'FAIL'} — ${label}`); };
const script = fileURLToPath(new URL('../scripts/gift-pro.js', import.meta.url));
const out = execFileSync(process.execPath, [script, 'Someone@Example.com', '--days', '30', '--sonnet', '500'], { encoding: 'utf8' });
const [, key, json] = out.match(/^SET license:(\S+) '(.+)'$/m);
const license = JSON.parse(json);
check('key passes the format check in api/validate.js', /^(FBT?|OP)-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(key) && license.key === key);
check('active now', isLicenseActive(license));
const realNow = Date.now;
Date.now = () => realNow() + 29 * 86_400_000; check('still active on day 29', isLicenseActive(license));
Date.now = () => realNow() + 31 * 86_400_000; check('ended on day 31', !isLicenseActive(license));
Date.now = realNow;

let used = 40, stored = license, models = [];
globalThis.fetch = async (url, opts) => {
    const body = JSON.parse(opts.body);
    if (String(url).startsWith('https://fake.upstash.io')) {
        const run = ([op, k]) => op.toLowerCase() === 'get' ? (String(k).startsWith('license:') ? Buffer.from(JSON.stringify(stored)).toString('base64') : null)
            : op.toLowerCase() === 'incr' ? ++used : 1;
        return new Response(JSON.stringify(Array.isArray(body[0]) ? body.map(c => ({ result: run(c) })) : { result: run(body) }));
    }
    models.push(body.model ?? 'gemini');
    return new Response('data: {"type":"content_block_delta","delta":{"text":"ok"}}\n\ndata: {"type":"message_stop"}\n\n');
};
const { default: handler } = await import('../api/chat.js');
const ask = async () => {
    const h = {}; models = [];
    const res = { headersSent: false, setHeader(k, v) { h[k] = v; }, status() { return this; }, json() { return this; }, write() {}, end() {} };
    await handler({ method: 'POST', headers: {}, body: { sessionId: 's', licenseKey: key, premium: true, messages: [{ role: 'user', content: 'x' }] } }, res);
    return h;
};
const log = console.log; console.log = (...a) => { if (a[0] !== 'chat-timing') log(...a); };
let h = await ask();
check('past the normal trial limit of 25, a gift still gets Sonnet', h['X-Premium-Limit'] === '500' && /sonnet/.test(models[0]));
stored = { ...license, premiumLimit: undefined }; used = 40; h = await ask();
check('an ordinary trial keeps its limit of 25', h['X-Premium-Limit'] === '25' && !/sonnet/.test(models[0]));
console.log = log;
console.log(`\n${passed}/${passed + failed} checks passed`);
process.exit(failed ? 1 : 0);
