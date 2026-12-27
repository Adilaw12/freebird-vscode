// scripts/gift-pro.js — makes a free Pro licence that ends by itself. No card, no renewal.
//
//   node scripts/gift-pro.js customer@example.com [--days 30] [--sonnet 500]
//
// It changes nothing: it prints a licence key and one command to paste into the Upstash console (CLI tab). The licence
// works as soon as that command has run. It is stored as a long trial, so the existing expiry rules end it on time.

import { generateKey } from '../lib/keygen.js';

const args = process.argv.slice(2);
const option = (name, fallback) => { const i = args.indexOf(name); return i < 0 ? fallback : Number(args.splice(i, 2)[1]); };
const days = option('--days', 30), sonnet = option('--sonnet', 500);
const email = (args[0] ?? '').trim().toLowerCase();
if (!/^[^\s@'"]+@[^\s@'"]+\.[^\s@'"]+$/.test(email) || !(days > 0 && days <= 365) || !(Number.isInteger(sonnet) && sonnet > 0)) {
    console.error('Usage: node scripts/gift-pro.js customer@example.com [--days 30] [--sonnet 500]');
    process.exit(1);
}

const now = new Date(), ends = new Date(now.getTime() + days * 86_400_000);
const key = generateKey('FBT');
const license = {
    key, plan: 'trial', status: 'active', email, gift: true, premiumLimit: sonnet,
    trialEndsAt: ends.toISOString(), createdAt: now.toISOString(), updatedAt: now.toISOString()
};
console.log(`Licence key for ${email}:\n\n  ${key}\n`);
console.log(`Free Pro until ${ends.toDateString()}, with ${sonnet} Sonnet steps a month.\n`);
console.log(`Paste this into the Upstash console to switch it on:\n\nSET license:${key} '${JSON.stringify(license)}'\n`);
