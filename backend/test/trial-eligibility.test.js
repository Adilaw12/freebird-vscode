// backend/test/trial-eligibility.test.js — the trial opens only after the free Agent runs.
import { hasUsedFreeRuns, recordTrialSignals } from '../lib/trialEligibility.js';

let passed = 0, failed = 0;
const check = (label, ok) => { ok ? passed++ : failed++; console.log(`${ok ? 'PASS' : 'FAIL'} — ${label}`); };

function fake() {
    const data = new Map();
    const redis = { data, get: async k => data.get(k) ?? null };
    const pipeline = {
        set: (k, v) => data.set(k, v),
        incrby: (k, n) => data.set(k, Number(data.get(k) ?? 0) + n),
        expire: () => {}
    };
    return { redis, pipeline };
}
const done = (detail, count = 1) => ({ name: 'agent_trial_completed', detail, count });
const id = 'm-abc123';

let { redis, pipeline } = fake();
check('a new device has runs left', await hasUsedFreeRuns(redis, id) === false);
recordTrialSignals(pipeline, id, [done('cloud', 2), { name: 'chat_opened' }]);
check('two cloud runs are not enough', await hasUsedFreeRuns(redis, id) === false);
recordTrialSignals(pipeline, id, [done('cloud')]);
check('the third cloud run opens the trial', await hasUsedFreeRuns(redis, id) === true);

({ redis, pipeline } = fake());
recordTrialSignals(pipeline, id, [done('byok', 4)]);
check('own-key users get five runs', await hasUsedFreeRuns(redis, id) === false);
recordTrialSignals(pipeline, id, [done('byok')]);
check('the fifth opens the trial', await hasUsedFreeRuns(redis, id) === true);

({ redis, pipeline } = fake());
recordTrialSignals(pipeline, id, [{ name: 'agent_trial_exhausted_shown' }]);
check('the used-up message opens the trial', await hasUsedFreeRuns(redis, id) === true);

({ redis } = fake());
redis.data.set(`agenttrial:${id}`, 23);
check('23 of 24 server requests are not enough', await hasUsedFreeRuns(redis, id) === false);
redis.data.set(`agenttrial:${id}`, 24);
check('a spent server budget opens the trial (telemetry off)', await hasUsedFreeRuns(redis, id) === true);

console.log(`\n${passed}/${passed + failed} checks passed`);
process.exit(failed ? 1 : 0);
