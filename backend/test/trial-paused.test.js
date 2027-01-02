// backend/test/trial-paused.test.js — no new trials unless TRIALS_OPEN=on.
process.env.UPSTASH_REDIS_REST_URL = 'https://redis.invalid';
process.env.UPSTASH_REDIS_REST_TOKEN = 'test';
const calls = [];
globalThis.fetch = async (url, init) => {
    calls.push(String(init?.body));
    return new Response(JSON.stringify({ result: 1 }), { headers: { 'content-type': 'application/json' } });
};
const { default: handler } = await import('../api/start-trial.js');

let passed = 0, failed = 0;
const check = (label, ok) => { ok ? passed++ : failed++; console.log(`${ok ? 'PASS' : 'FAIL'} — ${label}`); };
async function ask(body) {
    const out = {};
    const res = { setHeader() {}, status(c) { out.status = c; return this; }, json(b) { out.body = b; return this; }, end() { return this; } };
    await handler({ method: 'POST', headers: {}, body }, res);
    return out;
}

delete process.env.TRIALS_OPEN;
let r = await ask({ machineId: 'm-1', email: 'a@b.co' });
check('a new trial is refused while paused', r.status === 503 && r.body.code === 'TRIALS_PAUSED' && !r.body.key);
check('and no licence is written', !calls.join(' ').includes('license:'));

process.env.TRIALS_OPEN = 'on';
r = await ask({ machineId: 'm-1' });
check('with TRIALS_OPEN=on the usual checks run again', r.body.code === 'EMAIL_REQUIRED');

console.log(`\n${passed}/${passed + failed} checks passed`);
process.exit(failed ? 1 : 0);
