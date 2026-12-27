// Searching the project must always end, and must never freeze the extension (issue 20).
const vscode = require('./bootstrap');
const fs = require('fs'), os = require('os'), path = require('path');
const { execFileSync } = require('child_process');
const { suite, check } = require('./helpers');

async function run() {
    const { searchFileContents, findWorkspaceFiles, normalizePattern } = require('../out/agent/search.js');
    const { executeToolCall } = require('../out/agent/tools.js');
    const { ignoreFilter } = require('../out/agent/ignoreCheck.js');
    const saved = { folders: vscode.workspace.workspaceFolders, find: vscode.workspace.findFiles, cancel: vscode.CancellationTokenSource.prototype.cancel, rel: vscode.workspace.asRelativePath, path: process.env.PATH };
    const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'fb-srch-'));
    const put = (f, t) => { fs.mkdirSync(path.dirname(path.join(ws, f)), { recursive: true }); fs.writeFileSync(path.join(ws, f), t); };
    put('src/deep/math.ts', 'const a = 1;\nexport function add(x) { return x; }\n');
    put('src/other.js', 'add(1) // call(\n');
    put('node_modules/lib/x.js', 'add(2)\n');
    put('secret.key', 'add(3)\n');
    put('slow.txt', 'a'.repeat(40) + '!\n');
    let cancelled = 0;
    const all = ['src/deep/math.ts', 'src/other.js', 'secret.key', 'slow.txt'];
    vscode.workspace.workspaceFolders = [{ uri: { fsPath: ws } }];
    vscode.workspace.asRelativePath = u => path.relative(ws, u.fsPath ?? u).split(path.sep).join('/');
    vscode.workspace.findFiles = async () => all.map(f => ({ fsPath: path.join(ws, f) }));
    vscode.CancellationTokenSource.prototype.cancel = () => { cancelled++; };
    const timed = async p => { const t = Date.now(); return [await p, Date.now() - t]; };
    const tool = (t, signal) => executeToolCall(t, {}, async () => true, {}, 's', 't', signal);
    const noRipgrep = () => { process.env.PATH = path.join(ws, 'nothing'); };

    try {
        let hasRg = true;
        try { execFileSync('rg', ['--version'], { stdio: 'ignore' }); } catch { hasRg = false; }
        if (hasRg) {
            suite('search — ripgrep');
            const [r, ms] = await timed(searchFileContents(ws, 'function add', '**/*'));
            check('finds the line straight away, not after a 10s wait', ms < 3000 && r.lines.join() === 'src/deep/math.ts:2:export function add(x) { return x; }');
            const all = (await searchFileContents(ws, 'add\\(', '**/*')).lines.join('\n').replace(/\\/g, '/');
            check('skips node_modules and secret files', all.includes('src/other.js') && !/node_modules|secret/.test(all));
            check('"*.ts" looks in every folder', (await searchFileContents(ws, 'add', '*.ts')).lines.length === 1);
            const [none, fast] = await timed(searchFileContents(ws, 'zzz_nothing', '**/*'));
            check('no match is an answer, not a reason to search again slowly', none.lines.length === 0 && none.ended === 'done' && fast < 3000);
            check('an invalid pattern is searched as plain text', (await searchFileContents(ws, 'call(', '**/*')).lines.length === 1);
        }

        if (process.platform !== 'win32') {
            suite('search — a search program that never answers');
            const bin = path.join(ws, 'bin'); fs.mkdirSync(bin);
            fs.writeFileSync(path.join(bin, 'rg'), '#!/bin/sh\nexec /bin/sleep 30\n', { mode: 0o755 });
            process.env.PATH = bin + path.delimiter + saved.path;
            const [r, ms] = await timed(searchFileContents(ws, 'add', '**/*', { timeoutMs: 400 }));
            check('is ended at the time limit', r.ended === 'timeout' && ms < 2000);
            const ctl = new AbortController(); setTimeout(() => ctl.abort(), 200);
            const [s, ms2] = await timed(tool({ action: 'search_code', query: 'add' }, ctl.signal));
            check('Stop ends it at once', !s.success && /Stopped/.test(s.output) && ms2 < 2000);
        }

        suite('search — no ripgrep available');
        noRipgrep();
        const found = await searchFileContents(ws, 'add\\(', '**/*');
        check('the backup search finds the same lines', found.ended === 'done' && found.lines.length === 2 && !found.lines.join().includes('secret'));
        check('and accepts an invalid pattern', (await searchFileContents(ws, 'call(', '**/*')).lines.length === 1);
        let ticks = 0; const beat = setInterval(() => ticks++, 50);
        const [slow, ms] = await timed(searchFileContents(ws, '(\\w+\\s?)+$', '**/*', { timeoutMs: 1500 }));
        clearInterval(beat);
        check('a pattern that would run for hours is ended', slow.ended === 'timeout' && ms < 4000);
        check('and the extension keeps running meanwhile', ticks > 10);

        suite('list_files');
        vscode.workspace.findFiles = () => new Promise(() => {});
        const before = cancelled;
        const [stuck, ms3] = await timed(findWorkspaceFiles('**/*', 5, { timeoutMs: 200 }));
        check('a file list that never comes back is ended, and cancelled', stuck.ended === 'timeout' && ms3 < 1500 && cancelled === before + 1);
        const ctl = new AbortController(); setTimeout(() => ctl.abort(), 100);
        const [st] = await timed(tool({ action: 'list_files', pattern: '**/*' }, ctl.signal));
        check('Stop ends it', !st.success && /Stopped/.test(st.output));
        let asked; vscode.workspace.findFiles = async p => { asked = p; return []; };
        const none = await tool({ action: 'list_files', pattern: 'math.ts' });
        check('a bare file name is looked for in every folder', asked === '**/math.ts' && none.success && none.output.includes('**/math.ts'));
        await tool({ action: 'list_files', pattern: './src' });
        check('a folder name lists what is inside it', asked === 'src/**/*');
        check('other patterns', normalizePattern('src\\lib\\*.ts', ws) === 'src/lib/*.ts' && normalizePattern('*', ws) === '*' && normalizePattern('', ws) === '**/*' && normalizePattern('/src/', ws) === 'src/**/*');

        suite('ignore rules');
        fs.writeFileSync(path.join(ws, '.gitignore'), Array.from({ length: 150 }, (_, i) => `f${i}/**`).join('\n'));
        const ignored = ignoreFilter(ws), t0 = Date.now();
        for (let i = 0; i < 5000; i++) ignored(`src/a${i}.ts`);
        check('checking 5000 results is quick', Date.now() - t0 < 1000 && ignored('f3/x') && ignored('.env') && !ignored('src/a.ts'));
    } finally {
        process.env.PATH = saved.path;
        vscode.workspace.workspaceFolders = saved.folders; vscode.workspace.findFiles = saved.find; vscode.workspace.asRelativePath = saved.rel;
        vscode.CancellationTokenSource.prototype.cancel = saved.cancel;
        fs.rmSync(ws, { recursive: true, force: true });
    }
}
module.exports = { run };
if (require.main === module) run().then(() => process.exit(require('./helpers').summary() ? 0 : 1));
