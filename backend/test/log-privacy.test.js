// backend/test/log-privacy.test.js — licence keys and emails must not reach the server logs.
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { maskKey } from '../lib/maskKey.js';
let passed = 0, failed = 0;
const check = (label, ok) => { ok ? passed++ : failed++; console.log(`${ok ? 'PASS' : 'FAIL'} — ${label}`); };

check('a key is cut to its last four characters', maskKey('FBT-AAAA-BBBB-CCCC-WXYZ') === '…WXYZ');
check('a missing key is safe to log', maskKey(undefined) === '(no key)' && maskKey('short') === '(no key)');

// Any log line that puts a key, licence, email or machine id in its text, unless it is masked.
const LEAK = /console\.\w+\(.*\$\{(?!maskKey\()[^}]*(?:\bkey\b|licen[cs]eKey|email|machineId)[^}]*\}/i;
const leaks = [];
for (const dir of ['../api/', '../lib/']) {
    const base = fileURLToPath(new URL(dir, import.meta.url));
    for (const file of fs.readdirSync(base).filter(f => f.endsWith('.js')))
        fs.readFileSync(base + file, 'utf8').split('\n').forEach((line, i) => { if (LEAK.test(line)) leaks.push(`${file}:${i + 1}`); });
}
check(`no log line contains a key, email or machine id ${leaks.join(' ')}`, leaks.length === 0);
check('the check itself catches the old line', LEAK.test('console.log(`trial started: machine ${safeMachineId} -> ${key}`);'));

// A real trial, with the logs captured.
Object.assign(process.env, { UPSTASH_REDIS_REST_URL: 'https://fake.upstash.io', UPSTASH_REDIS_REST_TOKEN: 't' });
// This device has used its free Agent runs, so the trial is open to it.
const reply = c => ({ result: String(c[1]).startsWith('trial:eligible:') ? '1' : null });
globalThis.fetch = async (u, o) => { const b = JSON.parse(o.body); return new Response(JSON.stringify(Array.isArray(b[0]) ? b.map(reply) : reply(b))); };
process.env.TRIALS_OPEN = 'on'; // new trials are paused by default; this checks what an open one logs
const { default: handler } = await import('../api/start-trial.js');
const logged = [], log = console.log; let body, status = 200;
console.log = (...a) => logged.push(a.join(' '));
const res = { setHeader() {}, status(c) { status = c; return this; }, json(b) { body = b; return this; }, end() {} };
await handler({ method: 'POST', headers: {}, body: { machineId: 'machine-1234567890', email: 'someone@example.com' } }, res);
console.log = log;
const all = logged.join('\n');
check('a new trial still returns its key', status === 200 && /^FBT-/.test(body?.key ?? ''));
check('and its log line has no key, email or machine id', /trial started/.test(all) && !all.includes(body.key) && !all.includes('someone@') && !all.includes('machine-1234567890'));
console.log(`\n${passed}/${passed + failed} checks passed`);
process.exit(failed ? 1 : 0);
