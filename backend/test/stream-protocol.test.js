// backend/test/stream-protocol.test.js — the real api/chat.js behind a real HTTP server, with fake AI providers.
// Needs `npm install` in backend/. Run: cd backend && node test/stream-protocol.test.js
import http from 'node:http';

Object.assign(process.env, {
    GEMINI_API_KEY: 'g', ANTHROPIC_API_KEY: 'a',
    UPSTASH_REDIS_REST_URL: 'https://fake.upstash.io', UPSTASH_REDIS_REST_TOKEN: 't'
});
let passed = 0, failed = 0;
const check = (label, ok) => { ok ? passed++ : failed++; console.log(`${ok ? 'PASS' : 'FAIL'} — ${label}`); };

// Speeds up the two long timers in the code under test (10s heartbeat, 90s idle limit).
const realTimeout = globalThis.setTimeout, realInterval = globalThis.setInterval;
globalThis.setTimeout = (f, ms, ...x) => realTimeout(f, ms === 90_000 ? 300 : ms, ...x);
globalThis.setInterval = (f, ms, ...x) => realInterval(f, ms === 10_000 ? 50 : ms, ...x);

const counters = new Map();
const add = (k, n) => { const v = (counters.get(k) ?? 0) + n; counters.set(k, v); return v; };
const license = { status: 'active', plan: 'pro' };
const redis = ([op, key]) => {
    switch (String(op).toLowerCase()) {
        case 'incr': return add(key, 1);
        case 'decr': return add(key, -1);
        case 'get': return String(key).startsWith('license:') ? Buffer.from(JSON.stringify(license)).toString('base64') : null;
        default: return 1;
    }
};
let upstream; // { events, hang, onCancel }
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, opts) => {
    const u = String(url);
    if (u.startsWith('http://127.0.0.1')) return realFetch(url, opts);
    if (u.startsWith('https://fake.upstash.io')) {
        const body = JSON.parse(opts.body);
        const out = Array.isArray(body[0]) ? body.map(c => ({ result: redis(c) })) : { result: redis(body) };
        return new Response(JSON.stringify(out), { status: 200 });
    }
    const enc = new TextEncoder();
    return new Response(new ReadableStream({
        start(c) { upstream.events.forEach(e => c.enqueue(enc.encode(`data: ${JSON.stringify(e)}\n\n`))); if (!upstream.hang) c.close(); },
        cancel() { upstream.cancelled = true; }
    }), { status: 200 });
};

const { default: handler } = await import('../api/chat.js');
const server = http.createServer(async (req, res) => {
    let raw = ''; for await (const c of req) raw += c;
    req.body = JSON.parse(raw);
    res.status = c => { res.statusCode = c; return res; };
    res.json = o => { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(o)); return res; };
    await handler(req, res);
}).listen(0, '127.0.0.1');
await new Promise(r => server.once('listening', r));
const url = `http://127.0.0.1:${server.address().port}`;
const post = (body, signal) => fetch(url, { method: 'POST', signal, body: JSON.stringify({ messages: [{ role: 'user', content: 'x' }], sessionId: 's', ...body }) });
const pro = { licenseKey: 'FB-AAAA-BBBB-CCCC-DDDD', premium: true, streamProtocol: 2 };
const premiumUsed = () => [...counters].filter(([k]) => k.startsWith('premium:')).reduce((n, [, v]) => n + v, 0);
const quotaUsed = () => [...counters].filter(([k]) => !k.startsWith('premium:')).reduce((n, [, v]) => n + v, 0);

const delta = text => ({ type: 'content_block_delta', delta: { text } });
const stop = { type: 'message_stop' };
const quiet = console.error; console.error = () => {}; const log = console.log; 
const ask = async (up, body) => {
    counters.clear(); upstream = up;
    const res = await post(body); return { text: await res.text(), v: res.headers.get('x-stream-protocol') };
};
console.log = (...a) => { if (a[0] !== 'chat-timing') log(...a); };

let r = await ask({ events: [delta('Hel'), delta('lo'), stop] }, pro);
check('a complete answer ends with the end marker', r.v === '2' && r.text.replaceAll('\0', '') === 'Hello\u0004');
check('and uses one request of the allowance', premiumUsed() === 1);
r = await ask({ events: [delta('Hel'), { type: 'error', error: { type: 'overloaded_error' } }] }, pro);
check('a provider error partway is marked as failed', r.text.endsWith('\u0015'));
check('and is not charged', premiumUsed() === 0);
r = await ask({ events: [delta('Hel')] }, pro);
check('an answer that just stops is marked as failed', r.text.endsWith('\u0015'));
r = await ask({ events: [delta('Hel')], hang: true }, pro);
check('a silent provider is cut off, with heartbeats until then', r.text.endsWith('\u0015') && r.text.split('\0').length > 3 && upstream.cancelled);
r = await ask({ events: [delta('Hel\0\u0004lo'), stop] }, pro);
check('control characters in model text are removed', r.text.replaceAll('\0', '') === 'Hello\u0004');

const { streamProtocol, ...old } = pro;
r = await ask({ events: [delta('Hello'), stop] }, old);
check('older extensions get plain text and no new header', r.text === 'Hello' && r.v === null);

const gemini = text => ({ candidates: [{ content: { parts: [{ text }] } }] });
r = await ask({ events: [gemini('Hi')] }, { streamProtocol: 2 });
const normal = quotaUsed();
check('free tier (Gemini) completes normally', r.text.replaceAll('\0', '') === 'Hi\u0004' && normal > 0);
r = await ask({ events: [gemini('Hi'), { error: { status: 'UNAVAILABLE' } }] }, { streamProtocol: 2 });
check('a failed free answer is refunded', r.text.endsWith('\u0015') && quotaUsed() < normal);

counters.clear(); upstream = { events: [delta('Hel')], hang: true };
const ctl = new AbortController();
const res = await post(pro, ctl.signal); await res.body.getReader().read(); ctl.abort();
await new Promise(d => realTimeout(d, 150));
check('pressing Stop ends the provider request too', upstream.cancelled === true);

console.error = quiet;
console.log(`\n${passed}/${passed + failed} checks passed`);
server.closeAllConnections(); server.close();
process.exit(failed ? 1 : 0);
