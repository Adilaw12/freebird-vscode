// Finds ```tool blocks in a model reply.
//
// The old regex ended a block at the first ``` it met, so any call whose JSON contained a code fence (a README, a
// markdown file, a docstring) was cut in half and dropped. The scanner follows the JSON itself: braces inside
// strings don't count, and the block ends where the object ends.

export type ToolBlockStatus =
    | 'ok'
    /** The block is complete but its JSON is not valid. */
    | 'malformed'
    /** The reply ended before the block did (output limit). */
    | 'truncated';

export interface ToolBlock {
    start: number;
    end: number;
    status: ToolBlockStatus;
    json?: Record<string, unknown>;
}

/** Index just past the JSON object starting at `from`, or -1 if it never closes. */
function endOfObject(text: string, from: number): number {
    let depth = 0, inString = false;
    for (let i = from; i < text.length; i++) {
        const c = text[i];
        if (inString) {
            if (c === '\\') i++;
            else if (c === '"') inString = false;
        } else if (c === '"') inString = true;
        else if (c === '{') depth++;
        else if (c === '}' && --depth === 0) return i + 1;
    }
    return -1;
}

/** Models often put real line breaks inside a JSON string. That is invalid JSON, but the meaning is unambiguous. */
function escapeRawControlChars(json: string): string {
    let out = '', inString = false;
    for (let i = 0; i < json.length; i++) {
        const c = json[i];
        if (inString && c === '\\') { out += c + (json[++i] ?? ''); continue; }
        if (c === '"') inString = !inString;
        if (inString && c === '\n') out += '\\n';
        else if (inString && c === '\r') out += '\\r';
        else if (inString && c === '\t') out += '\\t';
        else out += c;
    }
    return out;
}

function parseObject(json: string): Record<string, unknown> | undefined {
    for (const candidate of [json, escapeRawControlChars(json)]) {
        try {
            const parsed = JSON.parse(candidate);
            if (parsed && typeof parsed === 'object' && typeof parsed.action === 'string') return parsed;
        } catch { /* try the next form */ }
    }
    return undefined;
}

export function scanToolBlocks(text: string): ToolBlock[] {
    const blocks: ToolBlock[] = [];
    const open = /```tool\b[ \t]*\r?\n?/g;
    let m: RegExpExecArray | null;
    while ((m = open.exec(text)) !== null) {
        const start = m.index;
        const body = open.lastIndex;
        const brace = body + (text.slice(body).match(/^\s*/)![0].length);

        if (text[brace] === '{') {
            const objectEnd = endOfObject(text, brace);
            const json = objectEnd > 0 ? parseObject(text.slice(brace, objectEnd)) : undefined;
            if (json) {
                const close = text.slice(objectEnd).match(/^\s*```/);
                const end = objectEnd + (close ? close[0].length : 0);
                blocks.push({ start, end, status: 'ok', json });
                open.lastIndex = end;
                continue;
            }
        }

        // Not usable as JSON. A closing fence on its own line means the block is complete but broken.
        const fence = text.slice(body).match(/\n[ \t]*```(?=[ \t]*(?:\r?\n|$))/);
        const end = fence ? body + fence.index! + fence[0].length : text.length;
        blocks.push({ start, end, status: fence ? 'malformed' : 'truncated' });
        open.lastIndex = end;
    }
    return blocks;
}

/**
 * True when a reply ends in what was clearly meant as a tool call, but not in a ```tool block: bare, or in a ```json
 * fence, sometimes with broken JSON. Nothing runs such a call, so the run would just stop. The caller asks the model
 * to send it again rather than running it, so an example or quoted text can never trigger a tool.
 */
export function hasUnrunToolCall(text: string, actions: readonly string[]): boolean {
    let rest = '', from = 0;
    for (const b of scanToolBlocks(text)) { rest += text.slice(from, b.start); from = b.end; }
    rest += text.slice(from);
    const call = new RegExp(`(?:^|\\n)[ \\t]*(?:\`\`\`(?:json)?[ \\t]*\\r?\\n\\s*)?\\(?\\{?\\s*"?action"\\s*:\\s*"(?:${actions.join('|')})"`, 'g');
    let last: RegExpExecArray | null = null;
    for (let m = call.exec(rest); m; m = call.exec(rest)) last = m;
    if (!last) return false;
    // Only at the end of the reply: a call followed by an explanation is an example.
    const after = rest.slice(last.index + last[0].length);
    const close = Math.max(after.lastIndexOf('}'), after.lastIndexOf(')'));
    return after.slice(close + 1).replace(/```/g, '').trim().length === 0;
}
