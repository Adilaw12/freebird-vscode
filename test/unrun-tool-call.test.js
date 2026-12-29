// A tool call written outside a ```tool block used to end the run silently. Listing files must not hang.
const vscode = require('./bootstrap');
const { makeFakeContext, suite, check } = require('./helpers');

async function run() {
    const { hasUnrunToolCall } = require('../out/agent/toolBlocks.js');
    const { executeToolCall } = require('../out/agent/tools.js');
    const actions = ['list_files', 'read_file', 'run_command'];

    suite('unrun tool calls');
    const has = t => hasUnrunToolCall(t, actions);
    check('bare call', has('Let me look.\n{"action":"list_files","pattern":"src/**"}'));
    check('json fence', has('```json\n{"action":"list_files"}\n```'));
    check('broken JSON', has('{"action":"list_files","pattern":}'));
    check('as the user reported it', has('(action":"list_files","pattern":)'));
    check('a proper block is not flagged', !has('```tool\n{"action":"list_files"}\n```'));
    check('an example followed by explanation is not flagged', !has('```json\n{"action":"run_command","command":"x"}\n```\nThat is the format.'));
    check('an unknown action is not flagged', !has('{"action":"submit"}'));
    check('ordinary text is not flagged', !has('All done.'));

    suite('the agent asks for an unrun call again, once');
    const { runAgentLoop } = require('../out/agent/loop.js');
    const bad = '{"action":"list_files","pattern":}';
    let asked = 0;
    await runAgentLoop({
        userMessage: 'list the files', history: [], git: {}, context: makeFakeContext(), sessionId: 's',
        provider: { async stream(_m, on) { asked++; on(bad); } },
        onEvent() {}, onApprovalNeeded: async () => true
    });
    check('asked twice in total, then left alone', asked === 2);

    suite('list_files can be stopped');
    const real = vscode.workspace.findFiles, folders = vscode.workspace.workspaceFolders;
    vscode.workspace.workspaceFolders = [{ uri: { fsPath: process.cwd() } }];
    vscode.workspace.findFiles = () => new Promise(() => {});
    const stop = new AbortController();
    setTimeout(() => stop.abort(), 20);
    const r = await executeToolCall({ action: 'list_files' }, {}, async () => true, makeFakeContext(), 's', 't', stop.signal);
    vscode.workspace.findFiles = real;
    vscode.workspace.workspaceFolders = folders;
    check('Stop ends a hanging listing', !r.success && r.output === 'Stopped by the user.');
}

module.exports = { run };
