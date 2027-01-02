// backend/test/sonnet-cost.test.js — agent steps cache the conversation, and a Sonnet 5.6 refusal goes to Sonnet 5.
import http from 'node:http';
Object.assign(process.env, { GEMINI_API_KEY: 'g', ANTHROPIC_API_KEY: 'a', UPSTASH_REDIS_REST_URL: 'https://fake.upstash.io', UPSTASH_REDIS_REST_TOKEN: 't' });
const { cacheConversation } = await import('../lib/anthropicModel.js');
let passed = 0, failed = 0;
const check = (label, ok) => { ok ? passed++ : failed++; console.log(`${ok ? 'PASS' : 'FAIL'} — ${label}`); };

const store = new Map(), usage = {}, asked = [];
const redis = ([op, key, a, b]) => {
    op = String(op).toLowerCase();
    if (op === 'get') return key.startsWith('license:') ? btoa(JSON.stringify({ status: 'active', plan: 'pro' })) : store.has(key) ? btoa(String(store.get(key))) : null;
    if (op === 'set') { store.set(key, a); return 'T0s='; }
    if (op === 'incr' || op === 'decr') { store.set(key, (store.get(key) ?? 0) + (op === 'incr' ? 1 : -1)); return store.get(key); }
    if (op === 'hincrby') usage[a] = (usage[a] ?? 0) + Number(b);
    return 1;
};
let answers;
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, opts) => {
    const u = String(url);
    if (u.startsWith('http://127.0.0.1')) return realFetch(url, opts);
    const body = JSON.parse(opts.body);
    if (u.startsWith('https://fake.upstash.io')) return new Response(JSON.stringify(Array.isArray(body[0]) ? body.map(c => ({ result: redis(c) })) : { result: redis(body) }));
    asked.push(body);
    const reply = answers[body.model];
    if (typeof reply === 'number') return new Response('no', { status: reply });
    return new Response(reply.map(e => `data: ${JSON.stringify(e)}\n\n`).join(''));
};
const { default: handler } = await import('../api/chat.js');
const server = http.createServer(async (req, res) => {
    let raw = ''; for await (const c of req) raw += c;
    req.body = JSON.parse(raw);
    res.status = c => { res.statusCode = c; return res; };
    res.json = o => { res.end(JSON.stringify(o)); return res; };
    await handler(req, res);
}).listen(0, '127.0.0.1');
await new Promise(r => server.once('listening', r));
const start = { type: 'message_start', message: { usage: { input_tokens: 10, cache_read_input_tokens: 90, output_tokens: 1 } } };
const say = text => [start, { type: 'content_block_delta', delta: { text } }, { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 5 } }, { type: 'message_stop' }];
const refuse = text => [start, ...(text ? [{ type: 'content_block_delta', delta: { text } }] : []), { type: 'message_delta', delta: { stop_reason: 'refusal' }, usage: { output_tokens: 1 } }, { type: 'message_stop' }];
const convo = [{ role: 'system', content: 'rules' }, { role: 'user', content: 'do it' }, { role: 'assistant', content: 'reading' }, { role: 'user', content: 'file text' }];
const ask = async (reply, extra = {}, keep = false) => {
    if (!keep) store.clear();
    asked.length = 0; Object.keys(usage).forEach(k => delete usage[k]); answers = reply;
    const res = await fetch(`http://127.0.0.1:${server.address().port}`, { method: 'POST', body: JSON.stringify({ messages: convo, sessionId: 's', licenseKey: 'FB-AAAA-BBBB-CCCC-DDDD', premium: true, streamProtocol: 2, effort: 'low', ...extra }) });
    return (await res.text()).replaceAll('\0', '');
};
const models = () => asked.map(b => b.model).join();
const used = () => [...store].filter(([k]) => k.startsWith('premium:')).reduce((n, [, v]) => n + v, 0);
const marked = b => JSON.stringify(b.messages).split('cache_control').length - 1;
const log = console.log, quiet = { error: console.error, warn: console.warn };
console.log = (...a) => { if (a[0] !== 'chat-timing') log(...a); }; console.error = console.warn = () => {};

let t = await ask({ 'claude-sonnet-5-6': say('ok') });
check('agent steps use Sonnet 5.6', t === 'ok\u0004' && models() === 'claude-sonnet-5-6');
check('the end of the conversation is cached', marked(asked[0]) === 1 && asked[0].messages.at(-1).content[0].cache_control.type === 'ephemeral' && asked[0].messages.at(-1).content[0].text === 'file text');
check('earlier messages are sent unchanged', JSON.stringify(asked[0].messages.slice(0, 2)) === JSON.stringify(convo.slice(1, 3)));
check('instructions are still cached', asked[0].system[0].cache_control.type === 'ephemeral');
check('nothing Sonnet 5.6 rejects is sent', !('temperature' in asked[0]) && !('thinking' in asked[0]) && asked[0].output_config.effort === 'low');
check('cost is recorded under 5.6', usage['paid:chat:sonnet-5-6:requests'] === 1 && usage['paid:chat:sonnet-5-6:cache_read'] === 90);
await ask({ 'claude-sonnet-5-6': say('ok') }, { effort: 'medium' });
check('the first step, which thinks harder, is not cached', marked(asked[0]) === 0);
await ask({ 'claude-haiku-5-5': say('ok') }, { premium: false });
check('non-premium steps use Haiku 5.5', models() === 'claude-haiku-5-5' && marked(asked[0]) === 1);
check('with nothing Haiku 5.5 rejects, and low effort', !('temperature' in asked[0]) && !('thinking' in asked[0]) && asked[0].output_config.effort === 'low' && asked[0].max_tokens > 2048);
let h = await ask({ 'claude-haiku-5-5': refuse(), 'claude-haiku-4-5-20251001': say('fine') }, { premium: false });
check('a Haiku 5.5 refusal is answered by Haiku 4.5, in the shape it accepts', h === 'fine\u0004' && models() === 'claude-haiku-5-5,claude-haiku-4-5-20251001' && !('output_config' in asked[1]));

t = await ask({ 'claude-sonnet-5-6': refuse(), 'claude-sonnet-5': say('done') });
check('a refusal is answered by Sonnet 5 instead', t === 'done\u0004' && models() === 'claude-sonnet-5-6,claude-sonnet-5');
check('and uses one step of the allowance', used() === 1);
check('and both requests are costed', usage['paid:chat:sonnet-5-6:requests'] === 1 && usage['paid:chat:sonnet:requests'] === 1);
await ask({ 'claude-sonnet-5': say('next') }, {}, true);
check('the next step goes straight to Sonnet 5', models() === 'claude-sonnet-5');
t = await ask({ 'claude-sonnet-5-6': refuse('Half an ans') });
check('a refusal partway is marked as failed and not charged', t.endsWith('\u0015') && used() === 0);
t = await ask({ 'claude-sonnet-5': say('again') }, {}, true);
check('so the retry gets a full answer from Sonnet 5', t === 'again\u0004' && models() === 'claude-sonnet-5');
t = await ask({ 'claude-sonnet-5-6': refuse(), 'claude-sonnet-5': refuse() });
check('if both refuse, the answer is empty and nothing loops', t === '\u0004' && asked.length === 2);
t = await ask({ 'claude-sonnet-5-6': refuse(), 'claude-sonnet-5': 529 });
check('if Sonnet 5 is down after a refusal, the step fails and is not charged', t === '\u0015' && used() === 0);
t = await ask({ 'claude-sonnet-5-6': 404, 'claude-sonnet-5': say('ok') });
check('if 5.6 is unavailable, Sonnet 5 answers', t === 'ok\u0004');

const img = [{ role: 'user', content: [{ type: 'text', text: 'a' }, { type: 'image', source: {} }] }];
check('messages with images keep their parts', cacheConversation(img)[0].content.length === 2 && cacheConversation(img)[0].content[1].cache_control && !img[0].content[1].cache_control);
check('empty messages are left alone', cacheConversation([{ role: 'user', content: '' }])[0].content === '' && cacheConversation([]).length === 0);

console.log = log; Object.assign(console, quiet);
console.log(`\n${passed}/${passed + failed} checks passed`);
server.closeAllConnections(); server.close();
process.exit(failed ? 1 : 0);
