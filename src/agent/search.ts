import * as vscode from 'vscode';
import * as path from 'path';
import * as fs from 'fs';
import { spawn } from 'child_process';
import { Worker } from 'worker_threads';
import { ignoreFilter } from './ignoreCheck';

// Every search here ends: with a result, at the time limit, or when the user presses Stop. None of them runs a
// pattern on the extension's own thread, where a slow one would freeze the whole extension, Stop included.

export const EXCLUDE_GLOB = '{**/node_modules/**,**/.git/**,**/dist/**,**/out/**,**/build/**}';
const EXCLUDED_DIRS = ['node_modules', '.git', 'dist', 'out', 'build'];
const SEARCH_TIMEOUT_MS = 20_000;
const MAX_OUTPUT_CHARS = 512 * 1024;
const MAX_MATCHES = 200;
const MAX_FALLBACK_FILES = 1000;
const MAX_FALLBACK_BYTES = 1024 * 1024;

export interface SearchOptions { signal?: AbortSignal; timeoutMs?: number }
type Ended = 'done' | 'timeout' | 'stopped';

/** Accepts what models actually send: "math.js", "*.ts", "./src", "src\\lib". VS Code matches those only at the top level. */
export function normalizePattern(pattern: string, root: string): string {
    const p = pattern.trim().replace(/\\/g, '/').replace(/^(?:\.?\/)+/, '');
    if (!p || p === '.' || p === '**') return '**/*';
    if (!/[*?{[]/.test(p)) {
        try {
            if (fs.statSync(path.join(root, p)).isDirectory()) return `${p.replace(/\/+$/, '')}/**/*`;
        } catch { /* not a folder at the top level */ }
    }
    return p === '*' || p.includes('/') ? p : `**/${p}`;
}

/** Workspace file search with a time limit and Stop. `ended` says whether the list may be incomplete. */
export async function findWorkspaceFiles(pattern: string, max: number, opts: SearchOptions = {}): Promise<{ files: vscode.Uri[]; ended: Ended }> {
    if (opts.signal?.aborted) return { files: [], ended: 'stopped' };
    const cancel = new vscode.CancellationTokenSource();
    let timer: NodeJS.Timeout | undefined, onStop: (() => void) | undefined;
    const limit = new Promise<{ files: vscode.Uri[]; ended: Ended }>(resolve => {
        timer = setTimeout(() => resolve({ files: [], ended: 'timeout' }), opts.timeoutMs ?? SEARCH_TIMEOUT_MS);
        onStop = () => resolve({ files: [], ended: 'stopped' });
        opts.signal?.addEventListener('abort', onStop, { once: true });
    });
    try {
        const search = Promise.resolve(vscode.workspace.findFiles(pattern, EXCLUDE_GLOB, max, cancel.token));
        search.catch(() => { /* cancelled after the limit: nobody is waiting for it */ });
        return await Promise.race([search.then(files => ({ files, ended: 'done' as const })), limit]);
    } finally {
        clearTimeout(timer);
        if (onStop) opts.signal?.removeEventListener('abort', onStop);
        cancel.cancel(); // no effect if it already finished
        cancel.dispose();
    }
}

/** ripgrep, as shipped inside VS Code (its folder has moved between versions), then any copy on the PATH. */
function ripgrepPaths(): string[] {
    const exe = process.platform === 'win32' ? 'rg.exe' : 'rg';
    const platform = `${process.platform}-${process.arch}`;
    const found: string[] = [];
    const appRoot = vscode.env.appRoot;
    if (appRoot) {
        for (const modules of ['node_modules', 'node_modules.asar.unpacked'])
            for (const rel of [['ripgrep', 'bin', exe], ['ripgrep', 'bin', platform, exe], ['ripgrep-universal', 'bin', platform, exe]]) {
                const file = path.join(appRoot, modules, '@vscode', ...rel);
                if (fs.existsSync(file)) found.push(file);
            }
    }
    return [...found, 'rg'];
}

interface RgResult { text: string; code: number | null; ended: Ended; missing?: boolean }

function runRipgrep(exe: string, args: string[], cwd: string, opts: SearchOptions): Promise<RgResult> {
    return new Promise(resolve => {
        if (opts.signal?.aborted) { resolve({ text: '', code: null, ended: 'stopped' }); return; }
        // No input pipe: given one and no folder, ripgrep reads the pipe instead of the files and waits forever.
        const child = spawn(exe, args, { cwd, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
        let text = '', settled = false;
        const finish = (r: Partial<RgResult>) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            opts.signal?.removeEventListener('abort', onStop);
            resolve({ text, code: null, ended: 'done', ...r });
            if (child.exitCode === null) child.kill('SIGKILL');
        };
        const onStop = () => finish({ ended: 'stopped' });
        const timer = setTimeout(() => finish({ ended: 'timeout' }), opts.timeoutMs ?? SEARCH_TIMEOUT_MS);
        opts.signal?.addEventListener('abort', onStop, { once: true });
        child.stdout.setEncoding('utf8').on('data', (chunk: string) => {
            text += chunk;
            if (text.length > MAX_OUTPUT_CHARS) { text = text.slice(0, text.lastIndexOf('\n')); finish({ code: 0 }); }
        });
        child.on('error', () => finish({ missing: true }));
        child.on('close', code => finish({ code }));
    });
}

// Runs in a worker thread, so a pattern that takes forever can be ended from outside.
const WORKER_CODE = `
const { workerData: d, parentPort } = require('worker_threads'), fs = require('fs');
let re; try { re = new RegExp(d.query); } catch { re = new RegExp(d.query.replace(/[.*+?^\${}()|[\\]\\\\]/g, '\\\\$&')); }
let left = d.max;
for (const f of d.files) {
    if (left <= 0) break;
    let text;
    try { if (fs.statSync(f.full).size > d.maxBytes) continue; text = fs.readFileSync(f.full, 'utf8'); } catch { continue; }
    if (text.includes('\\0')) continue;
    const hits = [], lines = text.split('\\n');
    for (let i = 0; i < lines.length && left > 0; i++)
        if (re.test(lines[i])) { hits.push(f.rel + ':' + (i + 1) + ': ' + lines[i].trim().slice(0, 300)); left--; }
    if (hits.length) parentPort.postMessage(hits);
}`;

function searchInWorker(files: { full: string; rel: string }[], query: string, opts: SearchOptions): Promise<{ lines: string[]; ended: Ended }> {
    return new Promise(resolve => {
        if (opts.signal?.aborted) { resolve({ lines: [], ended: 'stopped' }); return; }
        const lines: string[] = [];
        const worker = new Worker(WORKER_CODE, { eval: true, workerData: { files, query, max: MAX_MATCHES, maxBytes: MAX_FALLBACK_BYTES } });
        let settled = false;
        const finish = (ended: Ended) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            opts.signal?.removeEventListener('abort', onStop);
            resolve({ lines, ended });
            void worker.terminate();
        };
        const onStop = () => finish('stopped');
        const timer = setTimeout(() => finish('timeout'), opts.timeoutMs ?? SEARCH_TIMEOUT_MS);
        opts.signal?.addEventListener('abort', onStop, { once: true });
        worker.on('message', (hits: string[]) => lines.push(...hits));
        worker.on('error', () => finish('done'));
        worker.on('exit', () => finish('done'));
    });
}

/** Searches file contents. `query` is a regular expression, or plain text if it isn't a valid one. */
export async function searchFileContents(root: string, query: string, filePattern: string, opts: SearchOptions = {}): Promise<{ lines: string[]; ended: Ended }> {
    const deadline = Date.now() + (opts.timeoutMs ?? SEARCH_TIMEOUT_MS);
    const rest = () => ({ signal: opts.signal, timeoutMs: Math.max(1, deadline - Date.now()) });
    const pattern = normalizePattern(filePattern, root);
    const ignored = ignoreFilter(root);

    const args = ['--line-number', '--with-filename', '--no-heading', '--color', 'never', '--max-count', String(MAX_MATCHES), '--max-columns', '300', '--max-columns-preview'];
    if (pattern !== '**/*') args.push('--glob', pattern);
    for (const dir of EXCLUDED_DIRS) args.push('--glob', `!**/${dir}/**`); // after the pattern: the last match wins
    for (const exe of ripgrepPaths()) {
        let r = await runRipgrep(exe, [...args, '--', query, '.'], root, rest());
        if (r.missing) continue;
        // Exit code 2 with no output is usually an invalid pattern, such as "foo(": look for it as plain text.
        if (r.ended === 'done' && r.code === 2 && !r.text) r = await runRipgrep(exe, [...args, '--fixed-strings', '--', query, '.'], root, rest());
        if (r.missing || (r.ended === 'done' && r.code !== 0 && r.code !== 1 && !r.text)) continue;
        const lines = r.text.split(/\r?\n/).map(l => l.replace(/^\.[\\/]/, '')).filter(l => {
            const file = /^(.*?):\d+:/.exec(l)?.[1];
            return file !== undefined && !ignored(file);
        });
        return { lines, ended: r.ended };
    }

    const found = await findWorkspaceFiles(pattern, MAX_FALLBACK_FILES, rest());
    if (found.ended !== 'done') return { lines: [], ended: found.ended };
    const files = found.files
        .map(u => ({ full: u.fsPath, rel: vscode.workspace.asRelativePath(u) }))
        .filter(f => !ignored(f.rel));
    return searchInWorker(files, query, rest());
}
