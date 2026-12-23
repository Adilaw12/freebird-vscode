// The agent must not lose tool calls, report work it didn't do, or forget the request. Runs the real loop with
// scripted model replies.
const vscode = require('./bootstrap');
const fs = require('fs'), os = require('os'), path = require('path');
const { suite, check } = require('./helpers');

async function run() {
    const { runAgentLoop } = require('../out/agent/loop.js');
    const { parseToolCalls, stripToolBlocks } = require('../out/agent/tools.js');
    const { trimConversation } = require('../out/chat/history.js');
    const { OpenAIProvider } = require('../out/ai/openai.js');
    const block = o => '```tool\n' + JSON.stringify(o) + '\n```';
    const savedFolders = vscode.workspace.workspaceFolders;

    async function agent(files, replies, { native = false, approve = true } = {}) {
        const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'fb-rel-'));
        vscode.workspace.workspaceFolders = [{ uri: { fsPath: ws } }];
        for (const [f, c] of Object.entries(files)) fs.writeFileSync(path.join(ws, f), c);
        let i = 0; const sent = [], texts = [];
        const next = () => replies[Math.min(i++, replies.length - 1)];
        const provider = native
            ? { supportsNativeTools: true, async streamWithTools(m) {
                sent.push(m[m.length - 1].content); const r = next();
                return typeof r === 'string' ? { text: r, toolCalls: [] }
                    : { text: '', toolCalls: [{ id: 't' + i, name: r.action, input: r }] };
            } }
            : { async stream(m, on) { sent.push(m[m.length - 1].content); const r = next(); on(typeof r === 'string' ? r : block(r)); } };
        const store = { get: (k, d) => d, update: async () => {} };
        await runAgentLoop({
            userMessage: 'Do the first item in TODO.md', history: [], provider, git: {}, sessionId: 's',
            context: { globalState: store, workspaceState: store, subscriptions: [] },
            onEvent: e => { if (e.type === 'response-complete') texts.push(e.rawText); },
            onApprovalNeeded: async () => approve
        });
        const read = f => fs.readFileSync(path.join(ws, f), 'utf8');
        const out = { calls: i, sent, last: texts[texts.length - 1], files: Object.fromEntries(Object.keys(files).map(f => [f, read(f)])) };
        fs.rmSync(ws, { recursive: true, force: true });
        return out;
    }

    suite('agent reliability — tool call parsing');
    const readme = { action: 'write_file', path: 'README.md', content: '# Hi\n```bash\nnpm i\n```\n{ "x": "}" }' };
    check('a call whose content has code fences survives', parseToolCalls(block(readme))[0]?.content === readme.content);
    check('two calls and the text around them', parseToolCalls(`a\n${block(readme)}\nb\n${block({ action: 'git_status' })}`).length === 2);
    check('stripping removes the whole block', stripToolBlocks(`before\n${block(readme)}\nafter`).replace(/\s+/g, ' ') === 'before after');
    check('raw line breaks inside a string are accepted',
        parseToolCalls('```tool\n{"action":"write_file","path":"a","content":"x\ny"}\n```')[0]?.content === 'x\ny');
    check('a half-streamed call stays hidden', stripToolBlocks('Working\n```tool\n{"action":"write_file","content":"```js\nfoo') === 'Working');
    check('a broken call does not swallow the next one',
        parseToolCalls('```tool\n{"action":"x","a":"b"c"}\n```\n' + block({ action: 'git_status' })).length === 1);

    suite('agent reliability — finishing honestly');
    const files = { 'TODO.md': '- [ ] Return 404\n', 'app.js': 'return null;\n' };
    const tick = { action: 'edit_file', path: 'TODO.md', oldStr: '- [ ] Return', newStr: '- [x] Return' };
    const fix = { action: 'edit_file', path: 'app.js', oldStr: 'return null;', newStr: 'return 404;' };
    for (const native of [false, true]) {
        const n = native ? 'native' : 'cloud';
        let r = await agent(files, [tick, 'Done!', fix, 'Now it is done.'], { native });
        check(`${n}: ticking the box only gets the real work requested, and it happens`, r.files['app.js'] === 'return 404;\n' && r.last === 'Now it is done.');
        r = await agent(files, [tick, 'Done!'], { native });
        check(`${n}: if it still does nothing, the user is warned`, r.calls === 3 && /only file changed.*TODO\.md/.test(r.last));
        r = await agent(files, [fix, tick, 'Done.'], { native });
        check(`${n}: real work is not second-guessed`, r.calls === 3 && r.last === 'Done.');
        r = await agent(files, ['It returns null because…'], { native });
        check(`${n}: a plain answer is left alone`, r.calls === 1);
    }
    let r = await agent(files, [fix, 'OK, leaving it.'], { approve: false });
    check('a change the user rejected is not chased', r.calls === 2 && r.last === 'OK, leaving it.');
    r = await agent({ 'app.js': 'a: return null;\nb: return null;\n' }, [fix, 'Fixed b.']);
    check('an ambiguous edit changes nothing and is reported', r.files['app.js'] === 'a: return null;\nb: return null;\n' && /not applied: app\.js/.test(r.last));

    suite('agent reliability — history');
    let h = [];
    const turn = t => { h.push({ role: 'user', content: t }); for (let k = 0; k < 14; k++) h.push({ role: 'assistant', content: 'step' }, { role: 'user', content: 'tool output', fromTool: true }); h.push({ role: 'assistant', content: 'ok' }); };
    ['build the login page', 'add tests', 'rename the button', 'fix the header'].forEach(t => { turn(t); h = trimConversation(h); });
    check('the first request is still there after four long runs', h[0].content.includes('build the login page') && h[0].content.includes('add tests'));
    check('tool output is not listed as a request', !h[0].content.includes('tool output'));
    check('the history stays bounded and alternates', h.length <= 40 && h.every((m, k) => m.role === (k % 2 ? 'assistant' : 'user')));

    const realFetch = global.fetch; let body;
    global.fetch = async (_u, o) => { body = JSON.parse(o.body); throw new Error('stop'); };
    class Keyed extends OpenAIProvider { get apiKey() { return 'test'; } }
    await new Keyed().stream([{ role: 'user', content: 'x', fromTool: true }], () => {}).catch(() => {});
    global.fetch = realFetch;
    check('the internal marker is never sent to a provider', body && !JSON.stringify(body).includes('fromTool'));

    vscode.workspace.workspaceFolders = savedFolders;
}
module.exports = { run };
