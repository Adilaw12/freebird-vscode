// test/ollama-completion.test.js — tab completions on local Ollama: failures say what is wrong, and a model
// without fill-in-the-middle still completes.
require('./bootstrap');
const path = require('path');
const { suite, check, summary } = require('./helpers');

async function run() {
    const { OllamaProvider } = require(path.join(__dirname, '..', 'out', 'ai', 'ollama.js'));
    const realFetch = global.fetch;
    const failure = async () => { try { await new OllamaProvider().fillInMiddle('a', 'b'); } catch (err) { return err; } };
    try {
        suite('Ollama tab completion failures');
        global.fetch = async () => { throw new TypeError('fetch failed'); };
        check('not running is named', (await failure()).code === 'OLLAMA_UNREACHABLE');

        global.fetch = async () => new Response('{"error":"model not found"}', { status: 404 });
        const missing = await failure();
        check('a missing model carries its status and the fix', missing.status === 404 && missing.message.includes('ollama pull'));

        suite('a model without fill-in-the-middle');
        const asked = [];
        global.fetch = async url => {
            asked.push(String(url));
            return String(url).endsWith('/api/generate')
                ? new Response('{"error":"llama3 does not support insert"}', { status: 400 })
                : new Response('{"message":{"content":"done"}}\n');
        };
        const text = await new OllamaProvider().fillInMiddle('a', 'b', { fallbackPrompt: 'p' });
        check('is asked through chat instead', text === 'done' && asked[1].endsWith('/api/chat'));
    } finally {
        global.fetch = realFetch;
    }
}

module.exports = { run };

if (require.main === module) {
    run().then(() => process.exit(summary() ? 0 : 1));
}
