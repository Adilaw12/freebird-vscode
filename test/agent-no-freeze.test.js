// Nothing the agent waits for may wait forever, and losing a connection must not lose the work or the thread.
const vscode = require('./bootstrap');
const fs = require('fs'), os = require('os'), path = require('path');
const { makeFakeContext, suite, check } = require('./helpers');

async function run() {
    const { runShell } = require('../out/util/runShell.js');
    const { readOrStall } = require('../out/ai/streamGuard.js');
    const { CloudProvider } = require('../out/ai/cloud.js');
    const { runAgentLoop } = require('../out/agent/loop.js');
    const savedFolders = vscode.workspace.workspaceFolders, realFetch = global.fetch, realTimeout = global.setTimeout;
    const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'fb-frz-'));
    vscode.workspace.workspaceFolders = [{ uri: { fsPath: ws } }];
    const node = js => `"${process.execPath}" -e "${js}"`;
    const timed = async p => { const t = Date.now(); return [await p, Date.now() - t]; };

    suite('no freeze — commands');
    let r = await runShell(node("console.log('hi');process.exit(3)"), { cwd: ws, timeoutMs: 10000 });
    check('output and exit code come back', r.output === 'hi' && r.code === 3 && r.ended === 'exit');
    r = await runShell(node("process.stdin.on('end',()=>console.log('no input')).resume()"), { cwd: ws, timeoutMs: 10000 });
    check('a command that waits for input is not left waiting', r.ended === 'exit' && r.output === 'no input');
    const ctl = new AbortController();
    setTimeout(() => ctl.abort(), 2500); // long enough for a slow machine to start both processes
    // The grandchild writes its pid, so we can see whether it survived.
    fs.writeFileSync(path.join(ws, 'server.js'), "require('child_process').spawn(process.execPath,['-e','require(\"fs\").writeFileSync(\"pid\",String(process.pid));setInterval(()=>{},1e3)'],{stdio:'inherit'})");
    const [s, ms] = await timed(runShell(`"${process.execPath}" server.js`, { cwd: ws, timeoutMs: 20000, signal: ctl.signal }));
    check('Stop ends a running command at once', s.ended === 'stopped' && ms < 6500);
    const started = Number(fs.readFileSync(path.join(ws, 'pid'), 'utf8')); // throws if the command never got going
    const isAlive = () => {
        try {
            process.kill(started, 0);
            // A killed process nobody has reaped yet still answers signal 0 on Linux.
            return process.platform !== 'linux' || !/^State:\s+Z/m.test(fs.readFileSync(`/proc/${started}/status`, 'utf8'));
        } catch { return false; }
    };
    await new Promise(d => setTimeout(d, 200));
    if (!check('and everything it started', !isAlive()) && process.platform === 'win32') {
        // Says whether the kill was slow or refused, and cleans up the leftover process.
        const { spawnSync } = require('child_process');
        await new Promise(d => setTimeout(d, 2000));
        console.log(`  DETAIL still running after 2s more: ${isAlive()}`);
        const k = spawnSync(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'taskkill.exe'), ['/pid', String(started), '/T', '/F'], { encoding: 'utf8' });
        console.log(`  DETAIL taskkill: exit ${k.status} ${k.error?.code ?? ''} ${(k.stdout + k.stderr).trim()}`);
    }
    r = await runShell(node('setInterval(()=>{},1e3)'), { cwd: ws, timeoutMs: 500 });
    check('a command that never ends is reported as a timeout', r.ended === 'timeout');

    suite('no freeze — Freebird Cloud stream');
    const enc = new TextEncoder();
    const ask = async (chunks, { v2 = true, hang = false } = {}) => {
        let sent;
        global.fetch = async (_u, o) => {
            sent = JSON.parse(o.body);
            return new Response(new ReadableStream({ start(c) { chunks.forEach(x => c.enqueue(enc.encode(x))); if (!hang) c.close(); } }),
                { headers: v2 ? { 'X-Stream-Protocol': '2' } : {} });
        };
        let text = '', err = null;
        try { await new CloudProvider(makeFakeContext(), 's').stream([{ role: 'user', content: 'x' }], t => { text += t; }); } catch (e) { err = e; }
        return { text, code: err?.code, sent };
    };
    let a = await ask(['\u0000', 'Hel', '\u0000\u0000lo', '\u0004']);
    check('heartbeats never reach the text', a.text === 'Hello' && a.code === undefined && a.sent.streamProtocol === 2);
    a = await ask(['Hel']);
    check('an answer without its end marker is an error, not a finished answer', a.code === 'STREAM_DROPPED');
    a = await ask(['Hel', '\u0015']);
    check('a provider failure partway is named', a.code === 'STREAM_INTERRUPTED');
    a = await ask(['Hello'], { v2: false });
    check('an older backend still works', a.text === 'Hello' && a.code === undefined);
    global.setTimeout = (f, t, ...x) => realTimeout(f, t / 200, ...x);
    a = await ask(['Hel'], { hang: true });
    global.setTimeout = realTimeout;
    check('silence after the first text is caught', a.code === 'STREAM_STALLED');
    let cancelled = false;
    await readOrStall({ read: () => new Promise(() => {}), cancel: async () => { cancelled = true; } }, 20).catch(() => {});
    check('and the dead connection is closed', cancelled);

    suite('no freeze — losing the connection during a run');
    const lost = () => Object.assign(new Error('gone'), { code: 'STREAM_DROPPED' });
    const store = { get: (k, d) => d, update: async () => {} };
    async function agent(steps, native, signal) {
        fs.writeFileSync(path.join(ws, 'app.js'), 'one');
        let i = 0; const events = [];
        const provider = native
            ? { supportsNativeTools: true, async streamWithTools(_m, _t, on) {
                const x = steps[i++]; on('partial'); if (x instanceof Error) throw x;
                return typeof x === 'string' ? { text: x, toolCalls: [] } : { text: '', toolCalls: [].concat(x).map((c, k) => ({ id: `${i}${k}`, name: c.action, input: c })) };
            } }
            : { async stream(_m, on) {
                const x = steps[i++]; if (x instanceof Error) { on('```tool\n{"action":"wri'); throw x; }
                on(typeof x === 'string' ? x : [].concat(x).map(c => '```tool\n' + JSON.stringify(c) + '\n```').join('\n'));
            } };
        let err, history;
        try {
            history = await runAgentLoop({ userMessage: 'change app.js', history: [], provider, git: {}, sessionId: 's', signal,
                context: { globalState: store, workspaceState: store, subscriptions: [] },
                onEvent: e => events.push(e), onApprovalNeeded: async () => true });
        } catch (e) { err = e; }
        return { calls: i, err, history, events, file: fs.readFileSync(path.join(ws, 'app.js'), 'utf8') };
    }
    const edit = { action: 'edit_file', path: 'app.js', oldStr: 'one', newStr: 'two' };
    for (const native of [false, true]) {
        const n = native ? 'own key' : 'cloud';
        let x = await agent([edit, lost(), 'Changed it.'], native);
        check(`${n}: one lost answer is asked for again and the run finishes`, !x.err && x.calls === 3 && x.file === 'two');
        check(`${n}: the partial text is discarded`, x.events.filter(e => e.type === 'step-retry').length === 1
            && !JSON.stringify(x.history).includes('partial'));
        x = await agent([edit, lost(), lost()], native);
        const kept = x.err?.partialHistory ?? [];
        check(`${n}: a second loss is reported, with the run so far kept`, x.err?.code === 'STREAM_DROPPED' && x.calls === 3
            && kept[0]?.content === 'change app.js' && kept.some(m => m.content.includes('Edited app.js')) && /stopped early/.test(kept[kept.length - 1].content));
        check(`${n}: the kept history has no empty messages and ends with the assistant`, kept.every(m => m.content) && kept[kept.length - 1]?.role === 'assistant');
        x = await agent([Object.assign(new Error('q'), { code: 'QUOTA_EXCEEDED' })], native);
        check(`${n}: a quota error is not retried`, x.calls === 1 && x.err?.code === 'QUOTA_EXCEEDED');
        const stop = new AbortController();
        setTimeout(() => stop.abort(), 400);
        const [y, took] = await timed(agent([[{ action: 'run_command', command: node('setInterval(()=>{},1e3)') }, edit], 'never'], native, stop.signal));
        check(`${n}: Stop ends the command and skips the rest`, took < 6000 && y.calls === 1 && y.file === 'one');
    }

    global.fetch = realFetch;
    vscode.workspace.workspaceFolders = savedFolders;
    // Windows can hold a folder briefly after the processes in it end; a leftover temp folder is not a failure.
    try { fs.rmSync(ws, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); } catch { /* ok */ }
}
module.exports = { run };
