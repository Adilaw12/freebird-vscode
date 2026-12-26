import { Message } from '../ai/provider';

export const MAX_HISTORY_MESSAGES = 40;
const EARLIER = '[Earlier requests in this chat, oldest first. Older replies were dropped to save space.]';
const MAX_EARLIER = 10;
const MAX_EARLIER_CHARS = 400;

/**
 * Keeps the newest messages, plus a short list of what the user asked for before that.
 *
 * One agent run adds up to about 30 messages, nearly all tool output, so keeping "the last 40" dropped the user's
 * own request after a run or two and the agent lost track of the task.
 */
export function trimConversation(messages: Message[]): Message[] {
    if (messages.length <= MAX_HISTORY_MESSAGES) return messages;
    let cut = messages.length - (MAX_HISTORY_MESSAGES - 2);
    while (cut < messages.length && messages[cut].role !== 'user') cut++; // the kept part starts with a user message

    const earlier: string[] = [];
    for (const m of messages.slice(0, cut)) {
        if (m.role !== 'user' || m.fromTool) continue;
        if (m.content.startsWith(EARLIER)) {
            earlier.push(...m.content.split('\n').slice(1).map(l => l.replace(/^- /, '')));
            continue;
        }
        // Attached file text comes first, the request itself last: keep the end.
        const text = m.content.replace(/\s+/g, ' ').trim();
        earlier.push(text.length > MAX_EARLIER_CHARS ? '… ' + text.slice(-MAX_EARLIER_CHARS) : text);
    }
    const kept = messages.slice(cut);
    if (!earlier.length) return kept;
    return [
        { role: 'user', content: [EARLIER, ...earlier.slice(-MAX_EARLIER).map(t => `- ${t}`)].join('\n') },
        { role: 'assistant', content: 'Understood.' },
        ...kept
    ];
}
