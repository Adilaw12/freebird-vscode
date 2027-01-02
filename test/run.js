// test/run.js — runs the full test suite. Compile first: `npm run compile`
// must have been run so out/ reflects the current source before testing it
// (this suite tests the compiled output, not the .ts source, so it's
// testing exactly what ships).
//
// Usage: npm test

const path = require('path');
const fs = require('fs');

const outDir = path.join(__dirname, '..', 'out');
if (!fs.existsSync(outDir)) {
    console.error('out/ not found — run `npm run compile` first (or just `npm test`, which does this for you).');
    process.exit(1);
}

const { summary } = require('./helpers');

const suites = [
    require('./chat-html-syntax.test.js'),
    require('./byok-gate.test.js'),
    require('./unrun-tool-call.test.js'),
    require('./license-status.test.js'),
    require('./chunker.test.js'),
    require('./vector-math.test.js'),
    require('./index-store.test.js'),
    require('./ollama-completion.test.js'),
    require('./gemini-fallback.test.js'),
    require('./anthropic-fallback.test.js'),
    require('./model-route.test.js'),
    require('./share-escape.test.js'),
    require('./quota-race.test.js'),
    require('./checkout-pricing.test.js'),
    require('./checkpoint.test.js'),
    require('./fetch-url.test.js'),
    require('./verify-diagram.test.js'),
    require('./diagram-page.test.js'),
    require('./floorplan.test.js'),
    require('./message-content.test.js'),
    require('./backend-picker.test.js'),
    require('./prompt-templates.test.js'),
    require('./context-builder.test.js'),
    require('./ignore-check.test.js'),
    require('./auth-token.test.js'),
    require('./memory.test.js'),
    require('./rules.test.js'),
    require('./template-access.test.js'),
    require('./sse-buffer.test.js'),
    require('./agent-trial.test.js'),
    require('./template-welcome.test.js'),
    require('./api-keys.test.js'),
    require('./usage-stats.test.js'),
    require('./documents.test.js'),
    require('./cloud-errors.test.js'),
    require('./error-breaker.test.js'),
    require('./agent-reliability.test.js'),
    require('./agent-no-freeze.test.js'),
    require('./search-no-hang.test.js')
];

(async () => {
    for (const s of suites) {
        await s.run();
    }
    const ok = summary();
    process.exit(ok ? 0 : 1);
})();
