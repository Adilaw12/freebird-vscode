import { spawn, execFile } from 'child_process';
import * as path from 'path';

export interface ShellResult {
    output: string;
    code: number | null;
    ended: 'exit' | 'timeout' | 'stopped';
}

const MAX_BUFFER = 1024 * 1024;

const KILL_WAIT_MS = 3_000;

/**
 * Ends the command and everything it started, then calls `done`. Killing only the shell leaves dev servers and
 * watchers running. On Windows the kill is done by taskkill, which can take a second, so `done` waits for it:
 * otherwise the next step starts while the old process still holds its port and files.
 */
function killTree(pid: number | undefined, fallback: () => void, done: () => void): void {
    if (!pid) { fallback(); done(); return; }
    if (process.platform === 'win32') {
        // Full path, because VS Code can be started with a PATH that lacks System32.
        const taskkill = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'taskkill.exe');
        execFile(taskkill, ['/pid', String(pid), '/T', '/F'], { windowsHide: true, timeout: KILL_WAIT_MS }, err => {
            if (err) fallback();
            done();
        });
        return;
    }
    try { process.kill(-pid, 'SIGKILL'); } catch { fallback(); }
    done();
}

/** Runs a shell command that always ends: on its own, at the time limit, or when the user presses Stop. */
export function runShell(command: string, opts: { cwd: string; timeoutMs: number; signal?: AbortSignal }): Promise<ShellResult> {
    return new Promise((resolve, reject) => {
        if (opts.signal?.aborted) { resolve({ output: '', code: null, ended: 'stopped' }); return; }
        const child = spawn(command, {
            cwd: opts.cwd,
            shell: true,
            windowsHide: true,
            detached: process.platform !== 'win32', // own process group, so killTree can reach the children
            stdio: ['ignore', 'pipe', 'pipe']        // no input: a command that asks a question fails instead of waiting
        });
        let output = '', settled = false;
        let ending: 'timeout' | 'stopped' | undefined;
        const add = (text: string) => { if (output.length < MAX_BUFFER) output += text; };
        child.stdout.setEncoding('utf8').on('data', add);
        child.stderr.setEncoding('utf8').on('data', add);

        const finish = (code: number | null, ended: ShellResult['ended']) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            opts.signal?.removeEventListener('abort', onStop);
            resolve({ output: output.trim(), code, ended });
        };
        const end = (why: 'timeout' | 'stopped') => {
            if (ending || settled) return;
            ending = why;
            killTree(child.pid, () => child.kill('SIGKILL'), () => {
                // Don't wait for the pipes to close: a process that escaped the kill could hold them open.
                finish(null, why);
                child.stdout.destroy();
                child.stderr.destroy();
            });
        };
        const onStop = () => end('stopped');
        const timer = setTimeout(() => end('timeout'), opts.timeoutMs);
        opts.signal?.addEventListener('abort', onStop, { once: true });
        child.on('error', err => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            opts.signal?.removeEventListener('abort', onStop);
            reject(err);
        });
        child.on('close', code => finish(ending ? null : code, ending ?? 'exit'));
    });
}
