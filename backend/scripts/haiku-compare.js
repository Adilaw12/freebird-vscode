// backend/scripts/haiku-compare.js — the same ten tasks on Haiku 5.5 and Sonnet 5.6, side by side.
//
//   ANTHROPIC_API_KEY=... node backend/scripts/haiku-compare.js
//
// Writes haiku-compare.md with both answers, time taken and cost for each. Uses real API credit (a few cents).
// Read the answers yourself: the script does not grade them.

import { writeFileSync } from 'fs';
import { haikuBody } from '../lib/anthropicModel.js';
import { costOf } from '../lib/usageStats.js';

const TASKS = [
    'What is the difference between let, const and var in JavaScript?',
    'Why does `[10, 1, 5].sort()` return [1, 10, 5]? Show the fix.',
    'This throws "Cannot read properties of undefined". Fix it:\nconst names = data.users.map(u => u.name);',
    'Write a Python function that returns the n longest words in a text file, ignoring punctuation and case.',
    'Write a debounce function in TypeScript with correct types and a cancel method.',
    'Add input validation to this Express route:\napp.post("/signup", async (req, res) => { await db.users.insert(req.body); res.sendStatus(201); });',
    'Find the bug:\nasync function total(ids) { let sum = 0; ids.forEach(async id => { sum += await price(id); }); return sum; }',
    'Write a SQL query for the top 3 customers by spend in each country. Tables: customers(id, country), orders(customer_id, amount).',
    'Refactor this to remove the nesting:\nfunction f(u){ if(u){ if(u.active){ if(u.email){ return send(u.email) } else { return "no email" } } else { return "inactive" } } else { return "no user" } }',
    'Design the files and data model for a small todo app with user login, then write the API route for creating a todo.'
];

async function ask(model, prompt) {
    const messages = [{ role: 'user', content: prompt }];
    const body = model === 'claude-haiku-5-5'
        ? haikuBody({ maxTokens: 2048, messages })
        : { max_tokens: 16000, messages, output_config: { effort: 'low' } };
    const started = Date.now();
    const res = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-api-key': process.env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01' },
        body: JSON.stringify({ ...body, model, stream: false })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(`${model}: ${res.status} ${data?.error?.message ?? ''}`);
    const u = data.usage;
    return {
        text: data.content.filter(b => b.type === 'text').map(b => b.text).join(''),
        seconds: (Date.now() - started) / 1000,
        cost: costOf({ input: u.input_tokens, output: u.output_tokens, cache_write: 0, cache_read: 0 },
            model === 'claude-haiku-5-5' ? 'haiku-5-5' : 'sonnet-5-6'),
        stop: data.stop_reason
    };
}

if (!process.env.ANTHROPIC_API_KEY) {
    console.error('Set ANTHROPIC_API_KEY first.');
    process.exit(1);
}

const out = ['# Haiku 5.5 vs Sonnet 5.6\n'];
const total = { 'claude-haiku-5-5': 0, 'claude-sonnet-5-6': 0 };
for (const [i, task] of TASKS.entries()) {
    console.log(`Task ${i + 1} of ${TASKS.length}…`);
    out.push(`## ${i + 1}. ${task.split('\n')[0]}\n`);
    for (const model of Object.keys(total)) {
        const r = await ask(model, task);
        total[model] += r.cost;
        out.push(`### ${model} — ${r.seconds.toFixed(1)}s, $${r.cost.toFixed(5)}${r.stop === 'end_turn' ? '' : `, stopped: ${r.stop}`}\n\n${r.text}\n`);
    }
}
out.splice(1, 0, Object.entries(total).map(([m, c]) => `- ${m}: $${c.toFixed(4)} for all tasks`).join('\n') + '\n');
writeFileSync('haiku-compare.md', out.join('\n'));
console.log('Written to haiku-compare.md', total);
