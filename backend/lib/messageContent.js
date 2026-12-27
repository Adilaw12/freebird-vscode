// backend/lib/messageContent.js — tiny shared helper for api/chat.js.
//
// `content` is normally a plain string, but the extension's verify_diagram
// tool (Agent mode) can send an Anthropic-shaped content-block array when a
// tool result carries a rendered image (see src/ai/cloud.ts). Gemini
// doesn't understand that shape, so they need a safe text-only extraction
// instead of a stringified object landing in their request body.

/**
 * @param {string | Array<{type: string, text?: string}>} content
 * @returns {string}
 */
export function textOnlyContent(content) {
    if (!Array.isArray(content)) return content;
    const textBlock = content.find(b => b && b.type === 'text');
    return textBlock?.text ?? '[image omitted]';
}

/**
 * Marks the end of the conversation as an Anthropic prompt-cache breakpoint, so the next Agent-mode step reads
 * everything up to here from cache (0.1x the input price) instead of paying for it again. A write costs 1.25x,
 * so use it only where another step is likely to follow. Returns a new array; the input is not changed.
 *
 * @param {Array<{role: string, content: string | Array<object>}>} messages
 */
export function withCacheBreakpoint(messages) {
    const last = messages[messages.length - 1];
    if (!last) return messages;
    const blocks = Array.isArray(last.content) ? last.content : [{ type: 'text', text: last.content }];
    const tail = blocks[blocks.length - 1];
    // The API rejects cache_control on an empty text block.
    if (!tail || (tail.type === 'text' && !tail.text)) return messages;
    return [
        ...messages.slice(0, -1),
        { ...last, content: [...blocks.slice(0, -1), { ...tail, cache_control: { type: 'ephemeral' } }] }
    ];
}
