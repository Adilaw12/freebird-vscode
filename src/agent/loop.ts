import { isDesignConversation } from '../architecture/intent';
import { needsSonnet, changesThings } from './modelRoute';
import * as vscode from 'vscode';
import { Message, AIProvider, RichMessage, ToolResultEntry } from '../ai/provider';
import { parseToolCalls, executeToolCall, getWorkspaceTree, stripToolBlocks, nativeToToolCall,
         TOOL_SYSTEM_PROMPT, NATIVE_TOOL_GUIDELINES, NATIVE_TOOL_SCHEMAS, ToolCall, ToolFailure } from './tools';
import { GitService } from '../git/service';
import { buildFileContext } from '../chat/contextBuilder';
import { readProjectMemory, MEMORY_RELATIVE_PATH } from './memory';
import { readProjectRules, RULES_RELATIVE_PATH } from './rules';
import { trackEvent } from '../telemetry';
import { scanToolBlocks, hasUnrunToolCall } from './toolBlocks';
import { RunAudit } from './runAudit';
import { isLostStream } from '../ai/streamGuard';

const MAX_ITERATIONS = 15;

// A tool failing once or twice in a row and then recovering (wrong path,
// adjusts, succeeds) is normal agent behavior — not something to interrupt.
// Three in a row within one turn is a different pattern: the same class of
// failure repeating without the agent correcting course, and every retry
// resends the whole growing (uncached, for Anthropic) conversation history,
// so a stuck loop compounds in cost as fast as it does in iterations. Built
// after a real incident: telemetry showed tool_error spiking (run_command/
// read_file repeatedly, up to ~19 failures in one ~60s flush window) with a
// ~63:1 input:output token ratio on the Anthropic side for the same window —
// consistent with exactly this pattern running unchecked to MAX_ITERATIONS.
const MAX_CONSECUTIVE_TOOL_FAILURES = 3;

function circuitBreakerMessage(threshold: number): string {
    return (
        `⚠️ Stopped after ${threshold} tool calls failed in a row — continuing would likely just repeat ` +
        `the same failure without making progress. Check the tool cards above for what went wrong ` +
        `(a missing command, a bad path, or a permissions issue are common causes), fix it, then try again.`
    );
}

// Rough token estimates per model family
const MODEL_CONTEXT_LIMITS: Record<string, number> = {
    'claude': 200_000,
    'gpt-4o': 128_000,
    'gpt-4o-mini': 128_000,
    'deepseek': 128_000,
    'qwen': 32_000,
    'default': 8_000
};

export type AgentEvent =
    | { type: 'turn-start'; turnId: string }
    | { type: 'iteration-start' }
    | { type: 'text-chunk'; text: string }
    | { type: 'response-complete'; rawText: string }
    /** The answer was lost partway and is being asked for again: discard the partial text. */
    | { type: 'step-retry' }
    /** Plain-language progress line for the UI ("Waiting for the model…", "Writing deck.pptx…"). */
    | { type: 'status'; text: string }
    | { type: 'tool-start'; id: string; tool: ToolCall }
    | { type: 'tool-result'; id: string; tool: ToolCall; success: boolean; output: string; image?: { mimeType: string; base64: string }; failure?: ToolFailure };

export interface AgentRunOptions {
    userMessage: string;
    history: Message[];
    provider: AIProvider;
    git: GitService;
    context: vscode.ExtensionContext;
    sessionId: string;
    onEvent: (event: AgentEvent) => void;
    onApprovalNeeded: (id: string, description: string, preview: string) => Promise<boolean>;
    /** The user asked for Sonnet with /agent. */
    preferSonnet?: boolean;
    /** Free-tier Agent-mode trial run: tells CloudProvider to bill the capped trial budget. */
    agentTrial?: boolean;
    /** Overrides MAX_ITERATIONS — free trial runs are capped lower to bound cost. */
    maxIterations?: number;
    /** Set by the Stop button: ends the run between steps and aborts the in-flight model request. */
    signal?: AbortSignal;
}

function limitMessage(max: number): string {
    return (
        `⏸ Paused after ${max} steps in a row to keep the run bounded — nothing is lost. ` +
        `Say **continue** and I'll pick up where I left off.`
    );
}

function truncatedToolMessage(): string {
    return (
        `Your last reply was cut off by the output limit in the middle of a tool call, so nothing was executed. ` +
        `Retry with a SMALLER call: split big files into several write_file/edit_file calls of under ~150 lines each, ` +
        `and for a slide deck use create_presentation (one short structured call) instead of writing the file by hand. ` +
        `Do not apologise or restate the plan — just make the next call.`
    );
}

function malformedToolMessage(): string {
    return (
        `Your last tool call was not valid JSON, so nothing was executed. Send the same call again as one JSON object: ` +
        `escape double quotes inside strings as \\" and line breaks as \\n. Do not apologise or restate the plan.`
    );
}

function unrunToolMessage(): string {
    return (
        `Your last reply wrote a tool call outside a \`\`\`tool block, so it was NOT run. If you meant to run it, send it again ` +
        `as one valid JSON object inside a \`\`\`tool block, with a value for every field. If it was only an example, say so.`
    );
}

/**
 * Runs one model request, asking once more if the answer is lost partway. Safe because tools only run after a
 * complete answer, so a lost one has changed nothing.
 */
async function withOneRetry<T>(opts: AgentRunOptions, request: () => Promise<T>): Promise<T> {
    try {
        return await request();
    } catch (err: any) {
        if (opts.signal?.aborted || !isLostStream(err)) throw err;
        trackEvent('agent_step_retry', err.code);
        opts.onEvent({ type: 'step-retry' });
        opts.onEvent({ type: 'status', text: 'The connection dropped - asking the model again…' });
        return request();
    }
}

/** Attaches what the run did before it failed, so the next message doesn't start from nothing. */
function withPartialHistory(err: any, history: Message[]): any {
    if (err && typeof err === 'object') {
        const note = `[This run stopped early because of a connection or service error (${err.code ?? 'unknown'}). Any tool results above did happen.]`;
        const last = history[history.length - 1];
        err.partialHistory = last?.role === 'assistant'
            ? [...history.slice(0, -1), { ...last, content: `${last.content}\n\n${note}` }]
            : [...history, { role: 'assistant', content: note }];
    }
    return err;
}

function isAbort(err: any): boolean {
    return err?.name === 'AbortError' || err?.code === 'ABORT_ERR';
}

export async function runAgentLoop(opts: AgentRunOptions): Promise<Message[]> {
    const { provider, onEvent } = opts;

    const turnId = `turn-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    onEvent({ type: 'turn-start', turnId });

    if (provider.supportsNativeTools && provider.streamWithTools) {
        return runNativeToolLoop(opts, turnId);
    }
    return runTextParsedLoop(opts, turnId);
}

// ── Native tool calling loop (Anthropic/OpenAI/DeepSeek/Qwen) ────────────────

async function runNativeToolLoop(opts: AgentRunOptions, turnId: string): Promise<Message[]> {
    const { userMessage, history, provider, git, context, sessionId, onEvent, onApprovalNeeded } = opts;

    const fileContext = buildFileContext();
    const workspaceTree = await getWorkspaceTree();

    let systemContent =
        `You are Freebird, a free open-source AI coding assistant for VS Code. ` +
        `Help with writing, debugging, explaining, and improving code. ` +
        `Use markdown with language-tagged code blocks.\n\n` +
        NATIVE_TOOL_GUIDELINES;

    if (workspaceTree) {
        systemContent += `\n\nWorkspace files:\n${truncateToTokenBudget(workspaceTree, 4000)}`;
    }

    const projectRules = readProjectRules();
    if (projectRules) {
        systemContent += `\n\nProject rules (${RULES_RELATIVE_PATH}) — the user's own conventions for this project. Follow these even when they conflict with your own defaults:\n${projectRules}`;
        trackEvent('rules_loaded');
    }

    const projectMemory = readProjectMemory();
    if (projectMemory) {
        systemContent += `\n\nProject memory (${MEMORY_RELATIVE_PATH}):\n${projectMemory}`;
    }

    const userContent = fileContext ? `${fileContext}\n\n${userMessage}` : userMessage;

    const richMessages: RichMessage[] = [
        { role: 'user', content: systemContent },
        { role: 'assistant', content: 'Ready. I can read your entire codebase, edit files, run commands, and push to GitHub.' },
        ...history.map(m => ({ role: m.role, content: m.content }) as RichMessage),
        { role: 'user', content: userContent }
    ];

    const newHistory: Message[] = [
        ...history,
        { role: 'user', content: userMessage }
    ];

    let consecutiveToolFailures = 0;

    const nativeMax = opts.maxIterations ?? MAX_ITERATIONS;
    let nativeEnded = false;
    const audit = new RunAudit();
    for (let i = 0; i < nativeMax; i++) {
        if (opts.signal?.aborted) { nativeEnded = true; break; }
        onEvent({ type: 'iteration-start' });
        onEvent({ type: 'status', text: i === 0 ? 'Sending your request to the model…' : 'Reading the result and deciding the next step…' });

        let result;
        try {
            result = await withOneRetry(opts, () => provider.streamWithTools!(
                richMessages,
                NATIVE_TOOL_SCHEMAS,
                chunk => onEvent({ type: 'text-chunk', text: chunk }),
                { signal: opts.signal }
            ));
        } catch (err: any) {
            if (opts.signal?.aborted && isAbort(err)) { nativeEnded = true; break; }
            throw withPartialHistory(err, newHistory);
        }

        onEvent({ type: 'response-complete', rawText: result.text });
        newHistory.push({ role: 'assistant', content: result.text || '(used tools)' }); // providers reject empty messages

        if (result.toolCalls.length === 0) {
            const followUp = i < nativeMax - 1 ? audit.followUp() : undefined;
            if (followUp) {
                trackEvent('agent_finish_check');
                richMessages.push({ role: 'assistant', content: result.text || 'Done.' }, { role: 'user', content: followUp });
                newHistory.push({ role: 'user', content: followUp, fromTool: true });
                onEvent({ type: 'status', text: 'Checking that the work was really done…' });
                continue;
            }
            const warning = audit.warning();
            if (warning) {
                trackEvent('agent_finish_unverified');
                onEvent({ type: 'iteration-start' });
                onEvent({ type: 'text-chunk', text: warning });
                onEvent({ type: 'response-complete', rawText: warning });
            }
            nativeEnded = true;
            break;
        }

        // Add assistant message with tool calls to rich history
        richMessages.push({
            role: 'assistant',
            content: result.text || undefined,
            toolCalls: result.toolCalls
        });

        const toolResults: ToolResultEntry[] = [];
        let circuitBroken = false;

        for (const tc of result.toolCalls) {
            if (opts.signal?.aborted) break;
            const internalTool = nativeToToolCall(tc.name, tc.input);
            const id = `${tc.name}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
            onEvent({ type: 'tool-start', id, tool: internalTool });
            const toolResult = await executeToolCall(internalTool, git, onApprovalNeeded, context, sessionId, turnId, opts.signal);
            audit.record(internalTool, toolResult);
            onEvent({ type: 'tool-result', id, tool: internalTool, success: toolResult.success, output: toolResult.output, image: toolResult.image, failure: toolResult.failure });

            toolResults.push({
                toolCallId: tc.id,
                output: toolResult.output,
                isError: !toolResult.success,
                image: toolResult.image
            });

            consecutiveToolFailures = toolResult.success ? 0 : consecutiveToolFailures + 1;
            if (consecutiveToolFailures >= MAX_CONSECUTIVE_TOOL_FAILURES) {
                circuitBroken = true;
                break; // stop this batch — remaining queued tool calls in this response go unexecuted
            }
        }

        // Add tool results
        richMessages.push({ role: 'tool_result', toolResults });

        // Also add to plain history for context
        const toolSummary = toolResults.map(tr =>
            tr.isError ? `[ERROR] ${tr.output}` : tr.output
        ).join('\n\n---\n\n');
        newHistory.push({ role: 'user', content: trimForHistory(toolSummary || 'Stopped by the user.'), fromTool: true });

        if (circuitBroken) {
            trackEvent('agent_circuit_breaker_engaged');
            const message = circuitBreakerMessage(MAX_CONSECUTIVE_TOOL_FAILURES);
            onEvent({ type: 'iteration-start' });
            onEvent({ type: 'text-chunk', text: message });
            onEvent({ type: 'response-complete', rawText: message });
            newHistory.push({ role: 'assistant', content: message });
            nativeEnded = true;
            break;
        }
    }

    if (!nativeEnded) {
        const message = limitMessage(nativeMax);
        onEvent({ type: 'iteration-start' });
        onEvent({ type: 'text-chunk', text: message });
        onEvent({ type: 'response-complete', rawText: message });
        newHistory.push({ role: 'assistant', content: message });
    }

    return newHistory;
}

// ── Text-parsed loop (Ollama fallback) ───────────────────────────────────────

async function runTextParsedLoop(opts: AgentRunOptions, turnId: string): Promise<Message[]> {
    const { userMessage, history, provider, git, context, sessionId, onEvent, onApprovalNeeded } = opts;

    const fileContext = buildFileContext();
    const workspaceTree = await getWorkspaceTree();

    let systemContent =
        `You are Freebird, a free open-source AI coding assistant for VS Code. ` +
        `Help with writing, debugging, explaining, and improving code. ` +
        `Use markdown with language-tagged code blocks.` +
        TOOL_SYSTEM_PROMPT;

    if (workspaceTree) {
        systemContent += `\n\nWorkspace files:\n${truncateToTokenBudget(workspaceTree, 4000)}`;
    }

    const projectRules = readProjectRules();
    if (projectRules) {
        systemContent += `\n\nProject rules (${RULES_RELATIVE_PATH}) — the user's own conventions for this project. Follow these even when they conflict with your own defaults:\n${projectRules}`;
        trackEvent('rules_loaded');
    }

    const projectMemory = readProjectMemory();
    if (projectMemory) {
        systemContent += `\n\nProject memory (${MEMORY_RELATIVE_PATH}):\n${projectMemory}`;
    }

    // Freebird Cloud caches a system message; any other provider gets the prompt as a user turn, as before.
    const systemMessages: Message[] = provider.supportsSystemMessages
        ? [{ role: 'system', content: systemContent }]
        : [
            { role: 'user', content: systemContent },
            { role: 'assistant', content: 'Ready. I can read your entire codebase, edit files, run commands, and push to GitHub.' }
        ];

    const userContent = fileContext ? `${fileContext}\n\n${userMessage}` : userMessage;

    const messages: Message[] = [
        ...systemMessages,
        ...history,
        { role: 'user', content: userContent }
    ];

    const newHistory: Message[] = [
        ...history,
        { role: 'user', content: userMessage }
    ];

    let consecutiveToolFailures = 0;
    // Layout briefs make the Pro model plan silently for minutes; the floor-plan validator does the checking instead.
    const effort = isDesignConversation(userMessage, history) ? 'low' as const : undefined;

    const maxIter = opts.maxIterations ?? MAX_ITERATIONS;
    let ended = false;                // true once the loop stopped for a reason we already told the user about
    let truncatedRetries = 0;
    let askedToResend = false;
    const audit = new RunAudit();
    let useSonnet = opts.preferSonnet === true || needsSonnet(userMessage, history.slice(-6).some(m => m.fromTool));
    const say = (message: string) => {
        onEvent({ type: 'iteration-start' });
        onEvent({ type: 'text-chunk', text: message });
        onEvent({ type: 'response-complete', rawText: message });
        newHistory.push({ role: 'assistant', content: message });
    };

    for (let i = 0; i < maxIter; i++) {
        if (opts.signal?.aborted) { say('Stopped.'); ended = true; break; }

        let rawText = '';
        // The first step is where planning pays off; steps that just react to a tool result (read a file,
        // write the next one) don't need Sonnet to think as long, and thinking time is most of the wait.
        const stepEffort = i > 0 ? 'low' as const : effort;

        onEvent({ type: 'iteration-start' });
        onEvent({ type: 'status', text: i === 0 ? 'Sending your request to the model…' : 'Reading the result and deciding the next step…' });

        // premium: lets Freebird Cloud serve this from the Pro Sonnet allowance (see modelRoute.ts);
        // other providers ignore it.
        const onChunk = (chunk: string) => { rawText += chunk; onEvent({ type: 'text-chunk', text: chunk }); };
        try {
            try {
                await withOneRetry(opts, () => {
                    rawText = '';
                    return provider.stream(messages, onChunk, { premium: useSonnet, agentTrial: opts.agentTrial, effort: stepEffort, signal: opts.signal });
                });
            } catch (err: any) {
                // The Pro model can spend its whole budget planning and write nothing. Rather than end the
                // run, redo this one step on the fast model — it answers immediately, and the validators
                // give it concrete fixes to apply.
                if (err?.code !== 'EMPTY_RESPONSE' || rawText) throw err;
                await provider.stream(messages, onChunk, { premium: false, agentTrial: opts.agentTrial, effort: stepEffort, signal: opts.signal });
            }
        } catch (err: any) {
            if (opts.signal?.aborted && (isAbort(err) || err?.name === 'TimeoutError')) {
                onEvent({ type: 'response-complete', rawText });
                say('Stopped.');
                ended = true;
                break;
            }
            throw withPartialHistory(err, newHistory);
        }

        onEvent({ type: 'response-complete', rawText });
        newHistory.push({ role: 'assistant', content: rawText });

        const toolCalls = parseToolCalls(rawText);
        const lost = scanToolBlocks(rawText).filter(b => b.status !== 'ok');
        const cutOff = lost.length; // tool blocks that never closed or weren't valid JSON
        const malformed = lost.some(b => b.status === 'malformed');

        // A tool call that was cut off by the output limit used to vanish: the unfinished block is hidden from
        // the chat, nothing parsed, and the run simply ended with an empty-looking reply. Tell the model and
        // let it retry smaller instead.
        if (cutOff > 0 && toolCalls.length === 0 && truncatedRetries < 2) {
            truncatedRetries++;
            trackEvent(malformed ? 'agent_malformed_tool_call' : 'agent_truncated_tool_call');
            const brief = rawText.length > 400 ? rawText.slice(0, 400) + '\n… [cut off]' : rawText;
            const retryMsg = malformed ? malformedToolMessage() : truncatedToolMessage();
            messages.push({ role: 'assistant', content: brief }, { role: 'user', content: retryMsg });
            newHistory.push({ role: 'user', content: retryMsg, fromTool: true });
            onEvent({ type: 'status', text: malformed ? 'That step was not readable — asking the model to send it again…' : 'The reply was cut off mid-step — asking the model to redo it in smaller pieces…' });
            continue;
        }

        if (cutOff === 0 && toolCalls.length === 0 && !askedToResend && i < maxIter - 1
            && hasUnrunToolCall(rawText, NATIVE_TOOL_SCHEMAS.map(t => t.name))) {
            askedToResend = true;
            trackEvent('agent_unfenced_tool_call');
            const retryMsg = unrunToolMessage();
            messages.push({ role: 'assistant', content: rawText }, { role: 'user', content: retryMsg });
            newHistory.push({ role: 'user', content: retryMsg, fromTool: true });
            onEvent({ type: 'status', text: 'That step was not run — asking the model to send it again…' });
            continue;
        }

        if (toolCalls.length === 0) {
            if (!stripToolBlocks(rawText).trim()) {
                say(
                    malformed
                        ? 'The model kept sending a step Freebird could not read, so it was not run. Send the request again, or say **continue**.'
                        : cutOff > 0
                        ? 'The model kept running out of room before finishing that step. Try asking for it in smaller pieces (for example one section or one slide group at a time).'
                        : 'The model returned an empty reply that time. Send the request again, or say **continue**.'
                );
            } else {
                const followUp = i < maxIter - 1 ? audit.followUp() : undefined;
                if (followUp) {
                    trackEvent('agent_finish_check');
                    messages.push({ role: 'assistant', content: rawText }, { role: 'user', content: followUp });
                    newHistory.push({ role: 'user', content: followUp, fromTool: true });
                    onEvent({ type: 'status', text: 'Checking that the work was really done…' });
                    continue;
                }
                const warning = audit.warning();
                if (warning) {
                    trackEvent('agent_finish_unverified');
                    say(warning);
                }
            }
            ended = true;
            break;
        }

        const toolResultParts: string[] = [];
        let circuitBroken = false;
        let stopped = false;
        // Last image produced in this batch (e.g. verify_diagram's rendered
        // PNG) — attached to the next turn only if this provider can use it
        // (CloudProvider today; Ollama never sets supportsImageInput, so its
        // payload shape is untouched and it keeps getting text-only results).
        let diagramImage: { mimeType: string; base64: string } | undefined;

        for (const tool of toolCalls) {
            if (opts.signal?.aborted) { stopped = true; break; }
            const id = `${tool.action}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
            onEvent({ type: 'tool-start', id, tool });
            const result = await executeToolCall(tool, git, onApprovalNeeded, context, sessionId, turnId, opts.signal);
            audit.record(tool, result);
            if (!result.success || changesThings(tool.action)) { useSonnet = true; }
            onEvent({ type: 'tool-result', id, tool, success: result.success, output: result.output, image: result.image, failure: result.failure });
            toolResultParts.push(
                `Result of ${tool.action}:\n` +
                (result.success ? result.output : `[ERROR] ${result.output}`)
            );
            if (result.image) diagramImage = result.image;

            consecutiveToolFailures = result.success ? 0 : consecutiveToolFailures + 1;
            if (consecutiveToolFailures >= MAX_CONSECUTIVE_TOOL_FAILURES) {
                circuitBroken = true;
                break; // stop this batch — remaining queued tool calls in this response go unexecuted
            }
        }
        if (cutOff > 0) {
            toolResultParts.push(malformed
                ? `Note: another tool call in your reply was not valid JSON and was NOT run. Send it again, with quotes and line breaks inside strings escaped.`
                : `Note: another tool call in your reply was cut off by the output limit and was NOT run. Redo it as a smaller call.`);
        }

        const toolResultMsg = toolResultParts.join('\n\n---\n\n');
        // Pictures are large and every later step resends the whole conversation: keep only the newest few.
        if (diagramImage) {
            const withImage = messages.filter(m => m.image);
            for (const old of withImage.slice(0, Math.max(0, withImage.length - 2))) delete old.image;
        }
        messages.push({ role: 'assistant', content: rawText });
        messages.push({
            role: 'user',
            content: toolResultMsg || 'Stopped by the user.',
            ...(diagramImage && provider.supportsImageInput && { image: diagramImage })
        });
        newHistory.push({ role: 'user', content: trimForHistory(toolResultMsg || 'Stopped by the user.'), fromTool: true });

        if (stopped) {
            say('Stopped.');
            ended = true;
            break;
        }

        if (circuitBroken) {
            trackEvent('agent_circuit_breaker_engaged');
            say(circuitBreakerMessage(MAX_CONSECUTIVE_TOOL_FAILURES));
            ended = true;
            break;
        }
    }

    // The step budget ran out while the model still had work queued. This used to end the turn with no
    // message at all, which read as the agent going quiet.
    if (!ended) {
        trackEvent('agent_step_limit_reached');
        say(limitMessage(maxIter));
    }

    return newHistory;
}

// ── Token-aware context management ───────────────────────────────────────────

// Tool output kept in the conversation for LATER messages. Within the turn that ran the tool the model still gets
// the full output; afterwards it only needs enough to remember what happened. Uncapped, one 50k-character file read
// was resent on every following message, which made input the largest part of the Claude bill.
const HISTORY_TOOL_OUTPUT_CHARS = 3_000;

export function trimForHistory(text: string): string {
    if (text.length <= HISTORY_TOOL_OUTPUT_CHARS) return text;
    return text.slice(0, HISTORY_TOOL_OUTPUT_CHARS) +
        `\n… (${text.length - HISTORY_TOOL_OUTPUT_CHARS} more characters omitted from history; re-run the tool if you need it)`;
}

function estimateTokens(text: string): number {
    return Math.ceil(text.length / 3.5);
}

function truncateToTokenBudget(text: string, maxTokens: number): string {
    const estimated = estimateTokens(text);
    if (estimated <= maxTokens) return text;
    const charBudget = maxTokens * 3;
    const lines = text.split('\n');
    let result = '';
    for (const line of lines) {
        if (result.length + line.length + 1 > charBudget) {
            result += `\n… (${lines.length} total items, showing first ${result.split('\n').length})`;
            break;
        }
        result += (result ? '\n' : '') + line;
    }
    return result;
}

export { stripToolBlocks };
