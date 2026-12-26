// scripts/fim-bench.js — compares tab-completion models on gaps cut from real source files.
//
//   node scripts/fim-bench.js <folder> [more folders] [--cases 60] [--show 5]
//
// It hides a piece of a real line, asks each model to fill it, and compares the answer with what was there.
// Set the keys you have; models without a key are skipped:
//   DEEPINFRA_API_KEY   Qwen3-Coder 30B (raw and chat) and DeepSeek V4.1 Flash, hosted by DeepInfra
//   DEEPSEEK_API_KEY    DeepSeek's own FIM beta (their servers are in China: test with public code only)
//   GEMINI_API_KEY      what Freebird uses today, for comparison
//   FIM_URL + FIM_MODEL + FIM_API_KEY (+ FIM_FORMAT)   anything else
//
// The code in the folders is sent to those providers. Use code you are happy to share.

import { readFileSync, readdirSync, statSync } from 'fs';
import { join, extname, relative } from 'path';
import { fimComplete, fimConfig, cleanCompletion } from '../lib/fim.js';

const EXT = { '.ts': 'typescript', '.tsx': 'typescriptreact', '.js': 'javascript', '.jsx': 'javascriptreact', '.py': 'python', '.go': 'go', '.rs': 'rust', '.java': 'java', '.cs': 'csharp', '.php': 'php', '.css': 'css', '.html': 'html' };
const SKIP = /node_modules|\.git$|^out$|^dist$|^build$|\.min\.|\.d\.ts$/;
const args = process.argv.slice(2);
const option = (name, fallback) => { const i = args.indexOf(name); return i < 0 ? fallback : Number(args.splice(i, 2)[1]); };
const CASES = option('--cases', 60), SHOW = option('--show', 5);
if (!args.length) { console.error('Usage: node scripts/fim-bench.js <folder> [--cases 60] [--show 5]'); process.exit(1); }

const files = [];
const walk = dir => {
    for (const name of readdirSync(dir)) {
        if (SKIP.test(name)) continue;
        const p = join(dir, name), st = statSync(p);
        if (st.isDirectory()) walk(p);
        else if (EXT[extname(name)] && st.size > 400 && st.size < 200_000) files.push(p);
    }
};
args.forEach(walk);

// Seeded, so every model and every run gets the same gaps.
let seed = 42;
const random = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
const cases = [];
for (let tries = 0; files.length && cases.length < CASES && tries < CASES * 60; tries++) {
    const file = files[Math.floor(random() * files.length)];
    const lines = readFileSync(file, 'utf8').replace(/\r\n/g, '\n').split('\n');
    const n = 5 + Math.floor(random() * Math.max(1, lines.length - 10));
    const line = lines[n] ?? '', body = line.trim();
    if (body.length < 14 || body.length > 110 || /^(\/\/|\/?\*|#|<!--)/.test(body)) continue;
    const indent = line.length - line.trimStart().length;
    // Half the time the whole line is missing, half the time the user is partway through it.
    const words = [...line.matchAll(/(?<=[\s(.,=])(?=\w)/g)].map(m => m.index).filter(i => i > indent + 3 && i < line.length - 5);
    const partway = cases.length % 2 === 1 && words.length > 0;
    const cut = partway ? words[Math.floor(random() * words.length)] : indent;
    cases.push({
        file: relative(process.cwd(), file), lang: EXT[extname(file)], kind: partway ? 'partway' : 'whole line',
        prefix: (lines.slice(Math.max(0, n - 100), n).join('\n') + '\n' + line.slice(0, cut)).slice(-6000), // same limits as the extension
        suffix: ('\n' + lines.slice(n + 1, n + 21).join('\n')).slice(0, 1000),
        want: line.slice(cut)
    });
}
if (!cases.length) { console.error('No usable source files found.'); process.exit(1); }

const E = process.env, targets = [];
const DI = 'https://api.deepinfra.com/v1/openai';
if (E.DEEPINFRA_API_KEY) {
    const Q = 'Qwen/Qwen3-Coder-30B-A3B-Instruct', apiKey = E.DEEPINFRA_API_KEY;
    targets.push({ name: 'Qwen3-Coder 30B, raw', apiKey, url: `${DI}/completions`, model: Q, format: 'qwen' });
    targets.push({ name: 'Qwen3-Coder 30B, chat', apiKey, url: `${DI}/chat/completions`, model: Q, format: 'qwen-chat' });
    targets.push({ name: 'DeepSeek Flash (DeepInfra)', apiKey, url: `${DI}/completions`, model: 'deepseek-ai/DeepSeek-V4.1-Flash-1214', format: 'deepseek' });
}
if (E.DEEPSEEK_API_KEY) targets.push({ name: 'DeepSeek Flash (DeepSeek)', apiKey: E.DEEPSEEK_API_KEY, url: 'https://api.deepseek.com/beta/completions', model: 'deepseek-flash', format: 'suffix' });
if (fimConfig(E)) targets.push({ name: `custom: ${E.FIM_MODEL}`, ...fimConfig(E) });
if (E.GEMINI_API_KEY) targets.push({ name: 'Gemini Flash-Lite (today)', gemini: true });
if (!targets.length) { console.error('No API keys set. See the top of this file.'); process.exit(1); }

const SYSTEM =
    'You are a code-completion engine. Reply with ONLY the text to insert at <CURSOR>: no explanation, no markdown fences, ' +
    'never repeat surrounding code. Always give your best short continuation (finish the current line, or write the next ' +
    'line or two). Output nothing only if the file is clearly complete.';
async function gemini(c) {
    const res = await fetch('https://generativelanguage.googleapis.com/v1beta/models/gemini-3.1-flash-lite:generateContent', {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': E.GEMINI_API_KEY },
        body: JSON.stringify({
            systemInstruction: { parts: [{ text: SYSTEM }] },
            contents: [{ role: 'user', parts: [{ text: `File: ${c.file} (${c.lang})\n\n${c.prefix}<CURSOR>${c.suffix}` }] }],
            generationConfig: { maxOutputTokens: 128, temperature: 0.2 }
        }),
        signal: AbortSignal.timeout(10_000)
    });
    if (!res.ok) throw new Error(`http_${res.status}`);
    const raw = ((await res.json()).candidates?.[0]?.content?.parts ?? []).filter(p => !p.thought).map(p => p.text ?? '').join('');
    return { text: cleanCompletion(raw, c.prefix, c.suffix) };
}

const norm = s => s.replace(/\s+/g, '').replace(/["`]/g, "'").replace(/;$/, '');
function score(got, want) {
    const a = norm(got.replace(/^\n+/, '').split('\n')[0]), b = norm(want);
    if (!a) return 'empty';
    if (a === b) return 'exact';
    let i = 0; while (i < a.length && a[i] === b[i]) i++;
    return i >= b.length * 0.5 ? 'close' : 'wrong';
}
const pct = (xs, p) => xs.length ? [...xs].sort((x, y) => x - y)[Math.min(xs.length - 1, Math.floor(xs.length * p))] : NaN;

console.log(`${cases.length} gaps from ${files.length} files\n`);
const table = [], examples = [];
for (const t of targets) {
    const tally = { exact: 0, close: 0, wrong: 0, empty: 0, error: 0 }, ms = [], errors = {};
    for (const [i, c] of cases.entries()) {
        const started = Date.now();
        try {
            const { text } = t.gemini ? await gemini(c) : await fimComplete(t, c.prefix, c.suffix, { timeoutMs: 10_000 });
            ms.push(Date.now() - started);
            tally[score(text, c.want)]++;
            if (i < SHOW) (examples[i] ??= []).push([t.name, text]);
        } catch (err) {
            tally.error++;
            const why = err?.name === 'TimeoutError' ? 'timeout' : err?.message ?? 'failed';
            errors[why] = (errors[why] ?? 0) + 1;
            if (tally.error === 5 && !ms.length) break; // wrong key or model name: no point asking 60 times
        }
        process.stdout.write(`\r${t.name}: ${i + 1}/${cases.length}   `);
        await new Promise(r => setTimeout(r, 100));
    }
    process.stdout.write('\r' + ' '.repeat(60) + '\r');
    const done = ms.length || 1, share = n => `${Math.round(100 * n / done)}%`;
    table.push({
        model: t.name, exact: share(tally.exact), 'exact+close': share(tally.exact + tally.close), empty: share(tally.empty),
        'p50 ms': pct(ms, 0.5), 'p95 ms': pct(ms, 0.95), 'over 1.5s': share(ms.filter(x => x > 1500).length),
        errors: Object.entries(errors).map(([k, v]) => `${k} x${v}`).join(', ') || '-'
    });
}
console.table(table);
examples.forEach((answers, i) => {
    console.log(`\n${cases[i].file} (${cases[i].kind})\n  was: ${JSON.stringify(cases[i].want)}`);
    answers.forEach(([name, text]) => console.log(`  ${name}: ${JSON.stringify(text)}`));
});
console.log('\nTimes are from this computer. Freebird calls the model from Vercel, so real times will differ.');
