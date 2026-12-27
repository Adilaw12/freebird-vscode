// backend/test/fim.test.js — FIM completions: cleaning, rollout, and the real api/chat.js with fake providers.
Object.assign(process.env, { GEMINI_API_KEY: 'g', UPSTASH_REDIS_REST_URL: 'https://fake.upstash.io', UPSTASH_REDIS_REST_TOKEN: 't' });
const { cleanCompletion, fimConfig, inRollout, splitAtCursor } = await import('../lib/fim.js');
let passed = 0, failed = 0;
const check = (label, ok) => { ok ? passed++ : failed++; console.log(`${ok ? 'PASS' : 'FAIL'} — ${label}`); };

check('markdown fences are removed', cleanCompletion('```python\na + b\n```', '', '\n') === 'a + b');
check('special tokens end the answer', cleanCompletion('a + b<|fim_suffix|>junk', '', '') === 'a + b');
check('partway through a line, only that line is kept', cleanCompletion('x = 1\ny = 2', 'let ', ' + 5\n') === 'x = 1');
check('a closing bracket after the cursor still allows several lines', cleanCompletion('a,\n  b', 'f(', ')\n') === 'a,\n  b');
check('code already after the cursor is not repeated', cleanCompletion('foo();\nreturn bar;', '  ', '\n  return bar;\n}') === 'foo();');
check('a bracket already there is not doubled', cleanCompletion('name)', 'log(', ')') === 'name');
check('a closing brace already in the file is not doubled', cleanCompletion('a + b;\n}', '  return ', '\n}\n') === 'a + b;');
check('nor when the answer ends with a newline', cleanCompletion('a + b;\n}\n', '  return ', '\n}\n') === 'a + b;');
check('nor when it runs on past the function', cleanCompletion('a + b;\n}\n\nfunction c() {', '  return ', '\n}\n') === 'a + b;');
check('nor several of them', cleanCompletion('x();\n  }\n});', '', '\n  }\n});\n') === 'x();');
check('a complete nested block keeps its own brace', cleanCompletion('if (x) {\n  y();\n}', '', '\n}') === 'if (x) {\n  y();\n}');
check('a brace inside a string does not count', cleanCompletion('log("{");\n}', '', '\n}') === 'log("{");');
check('stops at a blank line', cleanCompletion('a();\n\nfunction next() {', '', '\n') === 'a();');
check('leading newline and indentation survive', cleanCompletion('\n    return x;', '{', '\n}') === '\n    return x;');
check('off without a key', fimConfig({}) === null);
check('0% by default', fimConfig({ FIM_API_KEY: 'k', FIM_URL: 'u', FIM_MODEL: 'm' }).percent === 0);
const ids = Array.from({ length: 2000 }, (_, i) => `user${i}`);
const share = ids.filter(i => inRollout(i, 20)).length / ids.length;
check('20% is about 20% of users, and the same ones each time', share > 0.16 && share < 0.24 && ids.every(i => inRollout(i, 20) === inRollout(i, 20)));
check('0% is nobody, 100% is everybody', !ids.some(i => inRollout(i, 0)) && ids.every(i => inRollout(i, 100)));
check('the file header is not sent as code', splitAtCursor('File: a.ts (typescript)\n\nlet x = <CURSOR>;').prefix === 'let x = ');
check('an ambiguous cursor is left to Gemini', splitAtCursor('a<CURSOR>b<CURSOR>c') === null);

let fimReply, sent, geminiCalls, dbDelay = 0, dbCount = 1, aborted = false;
globalThis.fetch = async (url, opts) => {
    const u = String(url);
    if (u.startsWith('https://fake.upstash.io')) {
        if (dbDelay) await new Promise(r => setTimeout(r, dbDelay));
        const b = JSON.parse(opts.body);
        return new Response(JSON.stringify(Array.isArray(b[0]) ? b.map(() => ({ result: dbCount })) : { result: dbCount }));
    }
    if (u.startsWith('https://fim.test')) {
        sent = JSON.parse(opts.body);
        opts.signal.addEventListener('abort', () => { aborted = true; });
        if (fimReply === 'slow') { await new Promise((ok, no) => { setTimeout(ok, 300); opts.signal.addEventListener('abort', () => no(opts.signal.reason)); }); return good(); }
        if (fimReply === 'hang') return new Promise((_, no) => opts.signal.addEventListener('abort', () => no(opts.signal.reason)));
        return fimReply;
    }
    geminiCalls++;
    return new Response(`data: ${JSON.stringify({ candidates: [{ content: { parts: [{ text: 'from gemini' }] } }] })}\n\n`);
};
const { default: handler } = await import('../api/chat.js');
const ask = async (extra = {}) => {
    geminiCalls = 0; sent = null; aborted = false; let text = '', status = 200; const headers = {};
    const res = { headersSent: false, setHeader(k, v) { headers[k] = v; }, status(c) { status = c; return this; }, json() { return this; }, write(t) { text += t; }, end() {} };
    await handler({ method: 'POST', headers: {}, body: { sessionId: 's', isTabCompletion: true,
        messages: [{ role: 'system', content: 'x' }, { role: 'user', content: 'File: a.js (javascript)\n\nadd(<CURSOR>)\n' }], ...extra } }, res);
    return { text, status, model: headers['X-Model-Used'], timing: headers['Server-Timing'] };
};
const alive = setInterval(() => {}, 1000); // AbortSignal.timeout alone doesn't keep Node running
const err = console.error, log = console.log; console.error = () => {}; console.log = (...a) => { if (a[0] !== 'chat-timing') log(...a); };
Object.assign(process.env, { FIM_API_KEY: 'k', FIM_URL: 'https://fim.test/v1', FIM_MODEL: 'Qwen/Qwen3-Coder', FIM_ROLLOUT_PERCENT: '0' });
const good = () => new Response(JSON.stringify({ choices: [{ text: '1, 2)' }] }));
fimReply = good(); let r = await ask();
check('at 0% nothing changes', r.text === 'from gemini' && sent === null);
process.env.FIM_ROLLOUT_PERCENT = '100';
fimReply = good(); r = await ask();
check('in the rollout, the FIM model answers', r.text === '1, 2' && r.model === 'Qwen3-Coder' && geminiCalls === 0);
check('the caller can see where the time went', /^checks;dur=\d+, model;dur=\d+, total;dur=\d+$/.test(r.timing));
check('it gets the FIM prompt', sent.prompt === '<|fim_prefix|>add(<|fim_suffix|>)\n<|fim_middle|>' && sent.temperature === 0);
fimReply = new Response('no', { status: 500 }); r = await ask();
check('an error falls back to Gemini', r.text === 'from gemini');
fimReply = 'hang'; const t = Date.now(); r = await ask();
check('a slow answer falls back to Gemini', r.text === 'from gemini' && Date.now() - t < 2500);
fimReply = good(); r = await ask({ isTabCompletion: false });
check('chat never goes to the FIM model', sent === null && r.text === 'from gemini');
fimReply = 'slow'; dbDelay = 200; const t2 = Date.now(); r = await ask();
check('the model runs alongside the checks, not after them', r.text === '1, 2' && Date.now() - t2 < 420);
dbCount = 9999; dbDelay = 50; r = await ask({ sessionId: 'over' });
check('over the limit: refused, nothing sent, model call cancelled', r.status === 429 && r.text === '' && aborted);
r = await ask({ sessionId: 'over' });
check('over the limit again: the model is not called at all', r.status === 429 && sent === null);
console.error = err; console.log = log;
console.log(`\n${passed}/${passed + failed} checks passed`);
process.exit(failed ? 1 : 0);
