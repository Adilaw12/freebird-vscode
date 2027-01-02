// Which steps of an Agent-mode run should use the Pro Sonnet allowance. Questions and small talk go to
// Haiku; building and changing things go to Sonnet. Keyword rules are rough, so a run that starts on
// Haiku moves to Sonnet as soon as it changes a file or a tool fails.

const QUESTION = /^(hi|hello|hey|thanks|thank you|say|what|why|how|when|where|which|who|is|are|does|do|did|explain|tell me|summari[sz]e)\b/i;
const BUILD = /\b(build|create|make|implement|add|write|generate|refactor|fix|change|update|edit|modify|rewrite|rename|remove|delete|migrate|convert|debug|design|scaffold|set ?up|install|deploy|audit|review|test|optimi[sz]e)\b/i;
const BROKEN = /\b(error|exception|traceback|not working|does ?n[o']t work|broken|fails?|failed|failing|crash(es|ed)?)\b/i;
const FOLLOW_UP = /^(yes|yeah|ok|okay|sure|go|go ahead|continue|do it|proceed|try again|again|still|please do)\b/i;

/** `hadToolWork` is true when recent turns ran tools, so "continue" picks up real work. */
export function needsSonnet(userMessage: string, hadToolWork = false): boolean {
    const text = userMessage.trim();
    if (BROKEN.test(text)) { return true; }
    if (hadToolWork && FOLLOW_UP.test(text)) { return true; }
    return !QUESTION.test(text) && BUILD.test(text);
}

const READ_ONLY = /^(read|list|search|get|show|fetch|find|git_status|git_diff|git_log)/;

/** A tool that changes something. */
export function changesThings(action: string): boolean {
    return !READ_ONLY.test(action);
}
