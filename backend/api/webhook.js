import Stripe from 'stripe';
import { Redis } from '@upstash/redis';
import { generateKey } from '../lib/keygen.js';
import { maskKey } from '../lib/maskKey.js';

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);
const redis  = Redis.fromEnv();

// Pro prices sold through /upgrade (monthly, annual, and the India prices).
const KNOWN_PRO_PRICE_IDS = [
    process.env.STRIPE_PRICE_PRO_MONTHLY,
    process.env.STRIPE_PRICE_PRO_ANNUAL,
    process.env.STRIPE_PRICE_PRO_INDIA_MONTHLY,
    process.env.STRIPE_PRICE_PRO_INDIA_ANNUAL
].filter(Boolean);

// Subscription lifecycle counters, in the same daily hash as the funnel, so
// renewals and churn show on the dashboard. Failures here never block the webhook.
async function countDaily(name) {
    const key = `telemetry:daily:${new Date().toISOString().slice(0, 10)}`;
    await redis.hincrby(key, name, 1).catch(() => {});
    await redis.expire(key, 90 * 24 * 60 * 60).catch(() => {});
}

async function getRawBody(req) {
    return new Promise((resolve, reject) => {
        const chunks = [];
        req.on('data', c => chunks.push(c));
        req.on('end',  () => resolve(Buffer.concat(chunks)));
        req.on('error', reject);
    });
}

export const config = { api: { bodyParser: false } };

export default async function handler(req, res) {
    if (req.method !== 'POST') return res.status(405).end();

    const rawBody = await getRawBody(req);
    const sig     = req.headers['stripe-signature'];

    let event;
    try {
        event = stripe.webhooks.constructEvent(rawBody, sig, process.env.STRIPE_WEBHOOK_SECRET);
    } catch (err) {
        console.error('Stripe webhook signature error:', err.message);
        return res.status(400).send(`Webhook Error: ${err.message}`);
    }

    try {
        switch (event.type) {

            case 'checkout.session.completed': {
                const session = event.data.object;
                const email   = session.customer_details?.email;
                if (!email) {
                    console.error('checkout.session.completed: no email found', session.id);
                    break;
                }

                // Determine plan from which Stripe Price was actually purchased —
                // never trust anything client-supplied for this. Configure
                // STRIPE_ENTERPRISE_PRICE_ID / STRIPE_TEAM_PRICE_ID / STRIPE_TEMPLATES_PRICE_ID
                // in Vercel to match each Payment Link's price; anything else defaults to 'pro'.
                let plan = 'pro';
                try {
                    const lineItems = await stripe.checkout.sessions.listLineItems(session.id, { limit: 1 });
                    const priceId = lineItems?.data?.[0]?.price?.id;
                    if (priceId && process.env.STRIPE_ENTERPRISE_PRICE_ID && priceId === process.env.STRIPE_ENTERPRISE_PRICE_ID) {
                        plan = 'enterprise';
                    } else if (priceId && process.env.STRIPE_TEAM_PRICE_ID && priceId === process.env.STRIPE_TEAM_PRICE_ID) {
                        plan = 'team';
                    } else if (priceId && process.env.STRIPE_TEMPLATES_PRICE_ID && priceId === process.env.STRIPE_TEMPLATES_PRICE_ID) {
                        plan = 'templates';
                    } else if (priceId && !KNOWN_PRO_PRICE_IDS.includes(priceId)) {
                        // Not a price /upgrade sells. It still gets Pro, as before, but it's
                        // logged and counted so a stray payment link can't go unnoticed.
                        console.error(`Checkout with unrecognised price ${priceId} granted pro:`, session.id);
                        await countDaily('unknown_price');
                    }
                } catch (err) {
                    console.error('Could not read line items, defaulting to pro plan:', err.message);
                }

                // Check if this customer already has a key (e.g. resubscribed)
                const existingCustomer = await redis.get(`customer:${session.customer}`);
                let key = existingCustomer?.key;

                if (!key) {
                    // Brand new subscriber — generate a fresh key
                    key = generateKey();
                }

                const license = {
                    email,
                    key,
                    stripeCustomerId:     session.customer,
                    stripeSubscriptionId: session.subscription,
                    plan,
                    status:    'active',
                    // Team plan only: this key's own record is the owner if
                    // teamOwnerKey === key. Seat keys generated later via
                    // api/team-seats.js point teamOwnerKey back to this one.
                    ...(plan === 'team' && { teamOwnerKey: key }),
                    // Templates plan: excluded from isLicenseActive's plan
                    // whitelist by design (see lib/license.js), so this flag is
                    // the only thing hasTemplateLibraryAccess() grants access on
                    // for a standalone purchase — it never implies Pro/chat access.
                    ...(plan === 'templates' && { templateLibrary: true }),
                    createdAt: existingCustomer?.createdAt ?? new Date().toISOString(),
                    updatedAt: new Date().toISOString()
                };

                await redis.set(`license:${key}`, license);

                // New team subscription: set up the seat roster with the owner
                // occupying the first of 5 seats. Skip if this is a resubscribe
                // (the team record already exists).
                if (plan === 'team' && !existingCustomer) {
                    const teamRecord = {
                        ownerKey:   key,
                        ownerEmail: email,
                        maxSeats:   5,
                        seatKeys:   [key],
                        createdAt:  license.createdAt
                    };
                    await redis.set(`team:${key}`, teamRecord);
                }

                await redis.set(`customer:${session.customer}`, { key, email, createdAt: license.createdAt });
                // Store session → key for the success page (expires after 2 hours)
                await redis.set(`session:${session.id}`, key, { ex: 7200 });

                // Funnel stage 3: a checkout completed — the bottom of the
                // conversion funnel. Recorded in the same daily telemetry hash
                // as quota_wall_shown / upgrade_clicked so the dashboard can
                // compute wall → click → paid conversion rates.
                const today = new Date().toISOString().slice(0, 10);
                const paidKey = `telemetry:daily:${today}`;
                await redis.hincrby(paidKey, plan === 'templates' ? 'templates_subscribed' : 'pro_subscribed', 1).catch(() => {});
                await redis.expire(paidKey, 90 * 24 * 60 * 60).catch(() => {});

                // Same breakdown as backend/api/telemetry.js's countryFunnel hash —
                // written here too so pro_subscribed lands next to
                // quota_wall_shown/upgrade_clicked for the same country, letting a
                // click-to-paid ratio be compared across countries. Only present
                // when Stripe collected a billing address on this Payment Link;
                // best-effort, never blocks license activation if absent.
                const billingCountry = session.customer_details?.address?.country;
                if (billingCountry && plan !== 'templates') {
                    const countryFunnelKey = `telemetry:countryFunnel:${today}`;
                    await redis.hincrby(countryFunnelKey, `${billingCountry}:pro_subscribed`, 1).catch(() => {});
                    await redis.expire(countryFunnelKey, 90 * 24 * 60 * 60).catch(() => {});
                }

                console.log(`Freebird ${plan} activated: licence ${maskKey(key)}`);
                break;
            }

            case 'customer.subscription.updated': {
                // Handles plan changes, trial endings, reactivations
                const sub          = event.data.object;
                const customerData = await redis.get(`customer:${sub.customer}`);
                if (!customerData?.key) break;

                const license = await redis.get(`license:${customerData.key}`);
                if (!license) break;

                const newStatus = sub.status === 'active' ? 'active' : sub.status;
                const now = new Date().toISOString();
                const { pastDueSince, ...rest } = license;
                await redis.set(`license:${customerData.key}`, {
                    ...rest,
                    status:    newStatus,
                    // Start the grace period the first time Stripe reports past_due.
                    ...(newStatus === 'past_due' && { pastDueSince: pastDueSince ?? now }),
                    updatedAt: now
                });
                console.log(`Subscription updated for licence ${maskKey(license.key)}: ${newStatus}`);
                break;
            }

            case 'customer.subscription.deleted': {
                const sub          = event.data.object;
                const customerData = await redis.get(`customer:${sub.customer}`);
                if (!customerData?.key) break;

                const license = await redis.get(`license:${customerData.key}`);
                if (!license) break;

                await redis.set(`license:${customerData.key}`, {
                    ...license,
                    status:    'cancelled',
                    updatedAt: new Date().toISOString()
                });

                // Team plan: cancelling the owner's subscription cancels every
                // seat too — seats only exist because the owner is paying.
                if (license.plan === 'team' && license.teamOwnerKey === customerData.key) {
                    const team = await redis.get(`team:${customerData.key}`);
                    if (team?.seatKeys?.length) {
                        for (const seatKey of team.seatKeys) {
                            if (seatKey === customerData.key) continue; // already updated above
                            const seatLicense = await redis.get(`license:${seatKey}`);
                            if (seatLicense) {
                                await redis.set(`license:${seatKey}`, {
                                    ...seatLicense,
                                    status:    'cancelled',
                                    updatedAt: new Date().toISOString()
                                });
                            }
                        }
                    }
                }

                await countDaily('subscription_cancelled');
                console.log(`Subscription cancelled for licence ${maskKey(license.key)}`);
                break;
            }

            case 'invoice.payment_failed': {
                const invoice      = event.data.object;
                const customerData = await redis.get(`customer:${invoice.customer}`);
                if (!customerData?.key) break;

                const license = await redis.get(`license:${customerData.key}`);
                if (!license) break;

                const now = new Date().toISOString();
                await redis.set(`license:${customerData.key}`, {
                    ...license,
                    status:    'past_due',
                    pastDueSince: license.pastDueSince ?? now,
                    updatedAt: now
                });
                await countDaily('payment_failed');
                console.log(`Payment failed for licence ${maskKey(license.key)}`);
                break;
            }

            case 'invoice.payment_succeeded': {
                const invoice      = event.data.object;
                // Skip the first invoice — handled by checkout.session.completed
                if (invoice.billing_reason === 'subscription_create') break;

                const customerData = await redis.get(`customer:${invoice.customer}`);
                if (!customerData?.key) break;

                const license = await redis.get(`license:${customerData.key}`);
                if (!license) break;

                // Drops pastDueSince, so a recovered payment ends the grace period.
                const { pastDueSince, ...rest } = license;
                await redis.set(`license:${customerData.key}`, {
                    ...rest,
                    status:    'active',
                    updatedAt: new Date().toISOString()
                });
                await countDaily('subscription_renewed');
                console.log(`Subscription renewed for licence ${maskKey(license.key)}`);
                break;
            }

            default:
                // Unhandled event type — safe to ignore
                break;
        }
    } catch (err) {
        console.error(`Webhook handler error for ${event.type}:`, err);
        // 500 so Stripe retries the event. Returning 200 here meant a failed Redis
        // write left a paying customer with no license, and nothing would retry it.
        return res.status(500).json({ error: 'Webhook handler failed' });
    }

    res.json({ received: true });
}
