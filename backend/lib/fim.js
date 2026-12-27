// backend/lib/fim.js — tab completions on a real fill-in-the-middle (FIM) model.
//
// A chat model asked to "fill the gap" often returns nothing or explains itself. FIM models are trained on
// prefix + suffix directly. Hosted ones come and go (Codestral retires 2026-12-31), so the model is configuration:
//
//   FIM_API_KEY           required; without it completions stay on Gemini
//   FIM_URL               e.g. https://api.deepinfra.com/v1/openai/completions
//   FIM_MODEL             e.g. deepseek-ai/DeepSeek-V4.1-Flash-1214
//   FIM_FORMAT            deepseek | suffix | qwen | qwen-chat   (how the gap is written; see FORMATS)
//   FIM_ROLLOUT_PERCENT   0-100, default 0. Each user stays on one side.
//
// Compare candidates with scripts/fim-bench.js before raising the percentage.
// 2026-12-26, 60 gaps, from Melbourne: DeepSeek Flash on DeepInfra 52% exact, p50 524ms, p95 971ms; Gemini Flash-Lite
// 47%, 952ms, 1435ms. Qwen3-Coder 30B on DeepInfra gave almost no usable answers in either format.

import { createHash } from 'crypto';

export const FIM_TIMEOUT_MS = 1_500; // a suggestion that arrives later than this is no use; Gemini takes over
const MAX_TOKENS = 96;

const qwen = (prefix, suffix) => `<|fim_prefix|>${prefix}<|fim_suffix|>${suffix}<|fim_middle|>`;
const QWEN_STOP = ['<|fim_prefix|>', '<|fim_suffix|>', '<|fim_middle|>', '<|endoftext|>'];

const FORMATS = {
    // Raw completion with the model's own FIM tokens. Needs a host that doesn't add a chat template.
    'qwen': (p, s) => ({ prompt: qwen(p, s), stop: QWEN_STOP }),
    // The same tokens inside a chat message, for hosts that only offer chat.
    'qwen-chat': (p, s) => ({ messages: [{ role: 'user', content: qwen(p, s) }], stop: QWEN_STOP }),
    'deepseek': (p, s) => ({ prompt: `<｜fim▁begin｜>${p}<｜fim▁hole｜>${s}<｜fim▁end｜>`, stop: ['<｜end▁of▁sentence｜>'] }),
    // The host builds the FIM prompt itself (Mistral, DeepSeek beta).
    'suffix': (p, s) => ({ prompt: p, suffix: s })
};

export function fimConfig(env = process.env) {
    if (!env.FIM_API_KEY || !env.FIM_URL || !env.FIM_MODEL) return null;
    const format = env.FIM_FORMAT || 'qwen';
    if (!FORMATS[format]) return null;
    const percent = Math.min(100, Math.max(0, Number(env.FIM_ROLLOUT_PERCENT) || 0));
    return { apiKey: env.FIM_API_KEY, url: env.FIM_URL, model: env.FIM_MODEL, format, percent };
}

/** Same user, same answer, so nobody flips between models while typing. */
export function inRollout(identity, percent) {
    return createHash('sha256').update(`fim:${identity}`).digest().readUInt32BE(0) % 100 < percent;
}

/** Splits the extension's completion message ("File: name (lang)\n\n<prefix><CURSOR><suffix>"). Null if ambiguous. */
export function splitAtCursor(content) {
    if (typeof content !== 'string') return null;
    const parts = content.split('<CURSOR>');
    if (parts.length !== 2) return null;
    return { prefix: parts[0].replace(/^File: [^\n]*\n\n/, ''), suffix: parts[1] };
}

/** True if the text has more closing than opening brackets. Brackets inside strings are ignored. */
function closesTooMuch(text) {
    const code = text.replace(/(["'`])(?:\\.|(?!\1)[^\\\n])*\1/g, '');
    return (code.match(/[)\]}]/g) ?? []).length > (code.match(/[([{]/g) ?? []).length;
}

/** Trims what FIM models add around a good answer: fences, special tokens, and code that already follows the cursor. */
export function cleanCompletion(raw, prefix, suffix) {
    let text = String(raw ?? '').split(/<\|(?:fim_|endoftext|file_sep|repo_name|im_)|<｜/)[0];
    const fence = text.trim().match(/^```[^\n]*\n([\s\S]*?)(?:\n```[\s\S]*)?$/);
    if (fence) text = fence[1];

    // Code after the cursor on the same line means only this line is being completed.
    const restOfLine = suffix.split('\n')[0];
    if (/[^\s)\]}>;,'"`]/.test(restOfLine)) text = text.split('\n')[0];
    // Otherwise stop at the first blank line: one thought per suggestion.
    else text = text.replace(/^(\s*\S[\s\S]*?)\n[ \t]*\n[\s\S]*$/, '$1');

    // Drop lines the file already has straight after the cursor.
    const next = suffix.split('\n').map(l => l.trim()).filter(Boolean);
    const lines = text.split('\n');
    const repeat = next.length ? lines.findIndex((l, i) => i > 0 && l.trim().length > 2 && l.trim() === next[0]) : -1;
    if (repeat > 0) text = lines.slice(0, repeat).join('\n');
    text = text.replace(/\s+$/, ''); // models often end with a newline, which would hide the last line from the check below
    // Closing brackets at the end that the file already has, e.g. "a + b;\n}" inside an existing function. Only when
    // the answer closes more than it opens, so a complete nested block keeps its own bracket.
    if (closesTooMuch(text)) {
        const out = text.split('\n');
        for (let n = Math.min(out.length - 1, next.length); n > 0; n--) {
            const end = out.slice(-n).map(l => l.trim());
            if (end.every((l, i) => l === next[i] && /^[)\]}]+[;,]?$/.test(l))) {
                text = out.slice(0, -n).join('\n');
                break;
            }
        }
    }
    // And characters already there on this line, e.g. the ")" an editor inserted.
    const tail = restOfLine.trimEnd();
    if (tail && !text.includes('\n') && text.endsWith(tail)) text = text.slice(0, -tail.length);

    return text.replace(/\s+$/, '');
}

/** One completion. Throws on any failure, with a short message that never contains the user's code. */
export async function fimComplete(config, prefix, suffix, { timeoutMs = FIM_TIMEOUT_MS, signal } = {}) {
    const res = await fetch(config.url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${config.apiKey}` },
        body: JSON.stringify({
            model: config.model, max_tokens: MAX_TOKENS, temperature: 0, ...FORMATS[config.format](prefix, suffix)
        }),
        signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]) : AbortSignal.timeout(timeoutMs)
    });
    if (!res.ok) throw new Error(`http_${res.status}`);
    const data = await res.json();
    const choice = data?.choices?.[0];
    const raw = choice?.text ?? choice?.message?.content;
    if (typeof raw !== 'string') throw new Error('unexpected_response');
    return { text: cleanCompletion(raw, prefix, suffix), raw, usage: data.usage };
}
