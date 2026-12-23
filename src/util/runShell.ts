import { spawn, execFile } from 'child_process';

export interface ShellResult {
    output: string;
    code: number | null;
    ended: 'exit' | 'timeout' | 'stopped';
}

const MAX_BUFFER = 1024 * 1024;

/** Ends the command and everything it started. Killing only the shell leaves dev servers and watchers running. */
function killTree(pid: number | undefined, fallback: () => void): void {
    if (!pid) { fallback(); return; }
    if (process.platform === 'win32') {
        execFile('taskkill', ['/pid', String(pid), '/T', '/F'], err => { if (err) fallback(); });
        return;
    }
    try { process.kill(-pid, 'SIGKILL'); } catch { fallback(); }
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
        // Answer straight away rather than waiting for the killed processes to let go of their output pipes.
        const end = (why: 'timeout' | 'stopped') => {
            killTree(child.pid, () => child.kill('SIGKILL'));
            finish(null, why);
            child.stdout.destroy();
            child.stderr.destroy();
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
        child.on('close', code => finish(code, 'exit'));
    });
}
