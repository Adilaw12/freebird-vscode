// backend/lib/trialEligibility.js — the 7-day Pro trial opens only after a device
// has used its free Agent-mode runs.
//
// Two signals, because the free runs are counted in two places:
//  - the extension counts runs locally and reports each one to api/telemetry.js
//    (3 on Freebird's model, 5 with the user's own key), which this records per device;
//  - api/chat.js spends a server budget of model requests (lib/agentTrial.js),
//    which still works when a user has telemetry switched off.

import { AGENT_TRIAL_MAX_REQUESTS } from './agentTrial.js';

const FREE_RUNS = { cloud: 3, byok: 5 }; // keep in step with src/license/agentTrial.ts
const TTL = 400 * 24 * 60 * 60;

const id48 = machineId => String(machineId).slice(0, 48);
const runsKey = (machineId, kind) => `trial:agentruns:${kind}:${id48(machineId)}`;
const usedKey = machineId => `trial:eligible:${id48(machineId)}`;

/** Adds this batch's free-run events to the pipeline. Other events are ignored. */
export function recordTrialSignals(pipeline, machineId, events) {
    if (!machineId) return;
    for (const evt of events) {
        if (evt?.name === 'agent_trial_exhausted_shown') {
            pipeline.set(usedKey(machineId), '1', { ex: TTL });
        } else if (evt?.name === 'agent_trial_completed') {
            const kind = evt.detail === 'byok' ? 'byok' : 'cloud';
            const count = Math.min(Math.max(parseInt(evt.count, 10) || 1, 1), FREE_RUNS.byok);
            pipeline.incrby(runsKey(machineId, kind), count);
            pipeline.expire(runsKey(machineId, kind), TTL);
        }
    }
}

export async function hasUsedFreeRuns(redis, machineId) {
    const [shown, cloud, byok, requests] = await Promise.all([
        redis.get(usedKey(machineId)),
        redis.get(runsKey(machineId, 'cloud')),
        redis.get(runsKey(machineId, 'byok')),
        redis.get(`agenttrial:${id48(machineId)}`)
    ]);
    return Boolean(shown)
        || Number(cloud) >= FREE_RUNS.cloud
        || Number(byok) >= FREE_RUNS.byok
        || Number(requests) >= AGENT_TRIAL_MAX_REQUESTS;
}
