// test/model-route.test.js — which Agent-mode requests use the Pro Sonnet allowance.
const path = require('path');
const { suite, check, summary } = require('./helpers');

async function run() {
    const { needsSonnet, changesThings } = require(path.join(__dirname, '..', 'out', 'agent', 'modelRoute.js'));

    suite('questions and small talk go to Haiku');
    for (const q of ['say hi', 'What does this function do?', 'how do I add a route in Express?', 'Explain the build step', 'thanks']) {
        check(q, needsSonnet(q) === false);
    }
    suite('building and fixing go to Sonnet');
    for (const q of ['Create a todo app from scratch', 'add tests for the parser', 'can you refactor this file', 'why does npm test fail with an error?', "it doesn't work"]) {
        check(q, needsSonnet(q) === true);
    }
    suite('follow-ups and tools');
    check('"continue" after tool work is real work', needsSonnet('continue', true) === true);
    check('"yes" in a plain chat is not', needsSonnet('yes') === false);
    check('reading is not changing', !changesThings('read_file') && !changesThings('search_code') && !changesThings('git_status'));
    check('writing is', changesThings('write_file') && changesThings('edit_file') && changesThings('run_command'));
}

module.exports = { run };

if (require.main === module) {
    run().then(() => process.exit(summary() ? 0 : 1));
}
