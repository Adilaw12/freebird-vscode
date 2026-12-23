// Checks what an agent run really changed before its "Done" is accepted.
//
// A run used to end as soon as the model replied without a tool call, whatever it claimed. A reported case: asked to
// do an item from a to-do file, the agent ticked the item, edited nothing else and reported success.

import * as path from 'path';
import { ToolCall, ToolResult } from './tools';

const FILE_TOOLS = new Set(['write_file', 'edit_file', 'copy_file', 'create_presentation', 'download_file']);
const TICKED = /\[[xX]\]/g;
const DOC_EXT = new Set(['.md', '.markdown', '.txt', '.mdx', '']);

const count = (s: unknown, re: RegExp) => (String(s ?? '').match(re) ?? []).length;

export class RunAudit {
    private readonly changed = new Set<string>();
    private readonly ticked = new Set<string>();
    private readonly failed = new Set<string>();
    private ranOtherWork = false;
    private asked = false;

    record(tool: ToolCall, result: ToolResult): void {
        // A command or a generated drawing can be the work itself, so its presence rules out "only ticked a box".
        if (result.success && /^(run_command|git_push|create_)/.test(tool.action)) this.ranOtherWork = true;
        if (!FILE_TOOLS.has(tool.action)) return;

        const file = String(tool.path ?? tool.destination ?? '');
        if (!file) return;
        if (!result.success) {
            // A rejected change is the user's decision, not unfinished work.
            if (!/^User rejected/.test(result.output)) this.failed.add(file);
            return;
        }
        this.failed.delete(file);
        this.changed.add(file);
        const added = tool.action === 'edit_file'
            ? count(tool.newStr, TICKED) > count(tool.oldStr, TICKED)
            : count(tool.content, TICKED) > 0;
        if (added && DOC_EXT.has(path.extname(file).toLowerCase())) this.ticked.add(file);
    }

    private get onlyTicked(): boolean {
        return !this.ranOtherWork && this.changed.size > 0 && [...this.changed].every(f => this.ticked.has(f));
    }

    private list(files: Set<string>): string {
        return [...files].join(', ');
    }

    /** What to send back to the model when it stops too early. Asked at most once per run. */
    followUp(): string | undefined {
        if (this.asked) return undefined;
        const facts: string[] = [];
        if (this.onlyTicked) {
            facts.push(`The only file changed in this run is ${this.list(this.changed)}, where you marked an item as done. Nothing else was edited and no command was run.`);
        }
        if (this.failed.size) facts.push(`These changes failed and were never applied: ${this.list(this.failed)}.`);
        if (!facts.length) return undefined;
        this.asked = true;
        return (
            `Automatic check before finishing. ${facts.join(' ')} ` +
            `If the request needs that work, do it now with tool calls. If it does not (the user only wanted the list updated, ` +
            `or the work already existed), say so plainly. Do not report work as done unless a tool result above shows it.`
        );
    }

    /** Shown to the user when the gap is still there at the end, so a wrong "Done" never stands alone. */
    warning(): string | undefined {
        const parts: string[] = [];
        if (this.onlyTicked) parts.push(`the only file changed in this run was ${this.list(this.changed)}`);
        if (this.failed.size) parts.push(`these changes failed and were not applied: ${this.list(this.failed)}`);
        return parts.length ? `⚠️ Freebird check: ${parts.join('; ')}.` : undefined;
    }
}
