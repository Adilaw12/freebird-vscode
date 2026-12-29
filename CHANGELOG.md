# Changelog

## \[0.16.1] — 2026-12-28

- File and code searches can no longer hang the agent.

## \[0.16.0] — 2026-12-28

### Changed

* **Ollama now stays local.** If Ollama is unreachable, Freebird no longer sends the request to the cloud. Turn on `freebird.ollama.cloudFallback` to restore that.

## \[0.15.9]

### Fixed

* **A tool call written the wrong way no longer ends the run silently.** The agent is asked once to send it again.
* **Listing files can be stopped**, and gives up after 30 seconds instead of waiting indefinitely.

## \[0.15.8] — 2026-12-26

### Fixed

* **The agent no longer sits silent on a dead connection.** Freebird Cloud now sends a heartbeat while the model thinks, so a lost connection is noticed within about 35 seconds instead of up to 5 and a half minutes. (Backend change: deploy `backend/` first. Until then the extension behaves as before.)
* **A lost step is retried once.** If the answer breaks off partway, Freebird asks again automatically. An answer cut off by the AI provider is no longer shown as finished.
* **Stop works during a command.** It ends the command and everything it started. Commands that run over 60 seconds are closed fully too, and the agent is told why.
* **A run that fails partway is remembered.** Say **continue** to pick up from the last finished step, and the undo card still appears for files already changed.
* **Approvals are harder to miss.** The status line says what Freebird is waiting for, and a notification appears after 20 seconds.
* **The agent checks its work before finishing.** If the only thing it did was tick an item in a to-do file, or a change failed and was never retried, it is asked once to finish the job or say plainly that it didn't. If the gap is still there, Freebird shows a warning.
* **File edits containing code fences are no longer dropped.** A README, markdown file or docstring with a code block used to break the tool call, so nothing was written. Line breaks inside a call are now accepted too.
* **An edit that matches several places is refused** instead of silently changing the first one.
* **Long chats remember what you asked for.** Older requests are kept as a short list when the chat is trimmed, and the open file is sent once with the current message instead of leaving old copies behind.
* **Usage limits are shown correctly.** The free-completions message said Pro was unlimited (it is 200 a day), and the chat's usage dots counted 20 free edits a day instead of 10.
* **Failed feedback sends are counted**, so a broken feedback form shows up on the dashboard.

### Changed

* **Pro tab completions are capped at 200 a day** (was 1,000). At the old cap, a heavy user cost more in model fees than the $9.90 price. At the cap, completions pause until midnight UTC, and the message points to Ollama, which has no limit.

## \[0.15.6] — 2026-11-10

### Changed

* **Payments move to Paddle.** Upgrade now opens a Paddle checkout instead of Stripe, so cards and local payment methods that failed before (including in India and Indonesia) work. Pro is $9.90 a month or $99 a year, Team is $25 a month for 5 seats, and the Template Library is $3 a month. Paddle is the seller of record and sends the receipt. (Backend change: already deployed.)
* **Signing in is optional when you buy.** Sign in with GitHub and your plan is saved to your account, with no key to paste. Or skip it: after paying, the confirmation page shows a license key to paste into `Freebird: Activate License`.
* **Manage Subscription uses Paddle.** It offers Update payment method and Cancel subscription. Trials have nothing to manage and say so.
* **Xendit is removed.** Its checkout, webhook and recharge code are gone.

### Fixed

* **Failures now say what went wrong.** A dropped connection, an unreachable network, a server error and a provider error each get their own name in the error message and in the counts, instead of all being filed as "unknown". "The AI provider returned an error" and "Free tier is temporarily at capacity" are no longer reported as "took too long".
* **Tab completion stops retrying a failing backend.** After five failures in a row, suggestions pause for two minutes (up to thirty if the backend keeps failing) instead of sending a request at every pause in typing. One successful reply starts it again.

## \[0.15.5] — 2026-10-31

### Added

* **Manage Subscription.** `Freebird: Manage Subscription` opens Stripe's customer portal, where Pro subscribers can cancel, change their card, or download invoices. Trials and licenses not linked to Stripe get a message instead. (Backend change: `backend/` must be deployed, and the Stripe Customer Portal must be turned on.)
* **Optional email at trial start.** Starting a trial asks for an email, which can be skipped by pressing Enter on an empty box. Esc cancels the trial. The email is used only for trial reminders and help.
* **Grace period for failed renewals.** A Pro subscription whose renewal payment fails keeps Pro for 7 days while Stripe retries the card, instead of losing access at once.

### Changed

* **Cloud tab completions use Gemini only.** The Cerebras path is removed. Cloud completions are still off by default; turn them on with `freebird.tabCompletion.enabled`.
* **Pro tab completions have a daily ceiling.** Pro, Team and trial completions go to Gemini, not Haiku, and are capped at 1,000 a day per license. At the cap, completions pause until midnight UTC and the message points to Ollama, which has no limit. Chat and agent work still use Haiku.
* **Stripe webhook errors are retried.** A failed handler now returns a 500, so Stripe retries the event instead of dropping it. Before, a failed write could leave a paying customer with no license.
* **Subscription lifecycle is counted.** Renewals, cancellations, failed payments, and checkouts at an unrecognised price now appear on the daily dashboard.

* **Tool errors say what failed.** Failed tool calls are counted with a cause (`tool_error:edit_file:match_failed`, `tool_error:read_file:not_found`, `run_command:timeout`, `run_command:exit`). A user clicking Reject is counted separately as `tool_rejected`. Only the cause is recorded, never file contents or paths.
* **Feedback asks for an email on a thumbs-down.** The address stays optional. The thank-you only promises a reply if one was left.
* **Completion check script** (`backend/scripts/completion-check.js`) runs real completion prompts through the endpoint and reports empty replies, latency and the model used. Not shipped to users.

### Fixed

* **Public numbers match the product.** The README said 20 free edits a day and unlimited chat on the free tier. The free cloud allowance is 10 a day, and chat on Ollama or BYOK is what's unlimited.

## \[0.15.4] — 2026-10-16

### Changed

* **Tab completions are off by default on Freebird Cloud.** Cloud completions came back empty most of the time, and each empty one still used the free daily allowance, so people ran out early. Turn them on in settings (`freebird.tabCompletion.enabled`) if you want to try them. Local Ollama completions stay on by default.

## \[0.15.3] — 2026-10-10

### Fixed

* **Works under any publisher namespace.** The same build now ships to the TenLabs and TenLabsAU listings. The version reported in telemetry, the welcome walkthrough and the update button now follow the listing you installed, instead of assuming TenLabs. The update button opens Open VSX for non-TenLabs listings.

## \[0.15.2] — 2026-10-10

### Added

* **Update notice.** When a newer version is out, the chat shows a card with an Update button. It appears each time the chat opens until you update. (Backend change: `backend/` must be deployed for the notice to appear.)

### Fixed

* **Clear messages when tab completion fails.** The warning now says what to do: add an API key, check a rejected key, fix the model setting, or check your rate limit or credit. Before, it showed the raw error text.

## \[0.15.1] — 2026-10-09

### Fixed

* **Lower Claude costs.** The Pro and free-chat system prompt was sent as a user message, so it was never cached on Freebird Cloud. It now goes as a system message, and repeated requests in a session can reuse the cached prompt.
* **Long chats cost less.** Tool output kept for later messages is capped at about 3,000 characters. The model still sees full output during the turn that produced it.
* **Fewer wasted tab-completion requests.** Cloud completions wait a little longer while you type. Once the free daily allowance is used up, Freebird stops sending requests until it resets, and a status-bar item shows the reset time.

## \[0.15.0] — 2026-10-07

### Added

* **Attach files to a chat.** A paperclip button, drag-and-drop (from your computer or the VS Code Explorer) and paste (screenshots) copy files into `.freebird/uploads/` so the agent can open them. Before this, a file outside the workspace simply could not be read.
* **`read_file` understands more than text.** Images are shown to the model (it can read a flyer or screenshot), and Word (.docx), PowerPoint (.pptx), Excel (.xlsx) and PDF files are text-extracted. `startLine`/`endLine` read part of a large file. Scanned PDFs and old .doc/.ppt/.xls say plainly what to do instead.
* **`create_presentation`.** Builds a real, editable PowerPoint deck (title, section, bullets, two-column, image, quote, stats and closing slides, with speaker notes) from one short structured call instead of thousands of tokens of hand-written XML. No new dependencies.
* **`remember` tool and `/remember`.** The agent saves durable notes to `.freebird/memory.md` on its own, with no approval step, and drops the oldest notes rather than letting the newest fall off the end of what is loaded.
* **Stop button, live progress line and "Approve all edits this chat".** The send button becomes Stop during a task; a line above the box shows what Freebird is doing and for how long ("Writing deck.pptx - 4.2k characters so far"); a notification appears if an approval is waiting while the sidebar is hidden.

* **Your conversation comes back.** The chat is saved per project (up to 7 days) and redrawn when you reopen the folder or reload the window; `/clear` removes it.

### Fixed

* **Long Pro answers were cut off near 8k tokens.** The cause was time as much as tokens: the cloud function stopped at 120 seconds. Pro requests now allow 16k tokens and 300 seconds. (Backend change — deploy `backend/` before publishing the extension.)
* **The agent going quiet.** A reply cut off by the output limit in the middle of a tool call was hidden from the chat and ended the run with no message; it now asks the model to redo it in smaller pieces. Hitting the 15-step limit, or an empty model reply, now says so and offers "continue" instead of stopping silently. Your message is echoed immediately rather than after the licence check, and the input box stays usable while a task runs.
* **Pro turning into Free after a settings loss.** The licence key is now also kept in the extension's own storage and restored at startup if the setting went missing (different profile, remote window, settings reset). When a saved key is not active, the chat says why (expired/cancelled vs. server unreachable) instead of silently showing Free.
* **Slower follow-up steps.** Steps that react to a tool result now use low reasoning effort, and old images are dropped from the conversation after a few steps.

### Added (earlier in this release)

* **Floor plans and building layouts.** `create_floor_plan` designs a plan from a structured spec instead of hand-written SVG. A validator reviews it like a design check — every room reachable by a door without crossing a private room, windows on habitable rooms, room sizes, bedroom count against the brief, circulation share — and a deterministic renderer draws it with computed dimensions, door swings, windows, scale bar and north arrow. Rule packs for residential, office, education, healthcare, retail and hotel buildings.
* **`architecture_reference`.** Design guidance (spec format, process, room sizes, stairs, accessibility, building-type notes) the agent can consult. It also searches your own notes in `.freebird/references/`, so licensed material you keep (for example excerpts from Neufert) can be used for any building type. See docs/architecture-references.md.
* **`create_drawing`.** Draws wireframes, maps and other spatial pictures as SVG, shows them on white paper, and returns a rendered image to the model so it can check and fix its own output.
* **In-product feedback.** A thumbs-up/down after a finished task, a short note after a failure, and a Send Feedback button and command. Unprompted asks are limited to once a day, wait until you have had a few results, and stop after you dismiss them three times; turn them off with `freebird.feedbackPrompts`. No email is collected.

### Changed

* **Diagram previews fit to the window and zoom.** Scroll to zoom, drag to pan, double-click to fit. Mermaid diagrams have a new readable style that follows your VS Code light or dark theme (the chat view was always dark before).
* The agent chooses the right tool: Mermaid for flows and relationships, `create_floor_plan` for building layouts, `create_drawing` for other spatial pictures.

### Fixed

* **Large answers failed or were cut off.** Agent-mode requests to Freebird Cloud asked for only 2,048 tokens, truncating whole files and drawings, and a gateway timeout surfaced as a bare "Cloud AI error (504)". They now ask for more, and a timeout gives a clear message with what to try.
* **Ollama tab completion never used Ollama's fill-in-the-middle endpoint**, and completions you had already typed past kept running to completion. FIM is now used (with the cloud as fallback), cancelled requests are aborted, and the "Ollama is unreachable" cooldown survives a window reload.

## \[0.14.3] — 2026-10-07

### Fixed

* **Ollama tab completion never used Ollama's fast fill-in-the-middle endpoint.** With the Ollama backend selected, completions went through the chat endpoint instead, which was slower and returned empty or chatty results more often. FIM is now used, with the cloud provider as the fallback if Ollama is down.
* **Tab completions the user had already typed past kept running to completion.** The request is now aborted when VS Code cancels it (cloud and Ollama), so it no longer wastes bandwidth or local CPU.
* **The "Ollama is unreachable" cooldown reset on every window reload**, re-triggering the fallback for the same outage. It is now remembered across reloads.

### Changed

* Tab-completion telemetry now separates completions cancelled before sending from those cancelled in flight, counts completions blocked by the daily quota, and records which backend produced each outcome.

## \[0.14.2] — 2026-10-05

### Changed

* **A more welcoming start screen.** The welcome text and icons were set at 25–40% opacity, which read as disabled; contrast is raised, the copy is warmer, and the screen now leads with state-aware cards — free users see their remaining free Agent runs and the days left of the all-templates window (both clickable), Pro users a one-line confirmation.

### Fixed

* **The panel and status bar looked unlicensed for the seconds the licence check took on every window open**, which read as having to activate Pro again. They now show the last known-good Pro state immediately and are corrected by the real check. Display only — never used to gate a feature.

## \[0.14.1] — 2026-10-05

### Changed

* **Free Haiku template runs: 2 a day on any template during the 7-day window** (was 1 a day, free templates only). The unlocked paid templates previously ran on Gemini Flash Lite during the window, which undersold the library. After day 7 it reverts to 1 a day on the 3 free templates. Applies to both `api/chat.js` and `api/fallback.js`; a chat request can never be what starts a device's window.

### Fixed

* **The 7-day all-templates window started the first time the template picker was opened**, not at first use, so a user who opened it days after installing got extra days. It now starts at activation.

## \[0.14.0] — 2026-10-05

### Added

* **Free Agent-mode runs.** Free-tier users now get 3 real Agent-mode runs (5 on their own API key) without starting the 7-day trial — via `/agent <request>` or the new **Run as agent** button on the multi-file prompt. Each run is capped at 8 tool iterations and gets a checkpoint. Cloud runs are served on Claude Haiku from a separate, server-enforced lifetime budget per identity (24 model requests, plus a per-IP daily limit), so they never touch the 10/day chat quota; BYOK runs cost nothing to serve. After the last run, the upgrade prompt offers the 7-day trial.
* **Every prompt template is free for the first 7 days.** The whole Template Library unlocks automatically for a device's first week, then locks again (Pro and the standalone subscription are unaffected). The window is anchored server-side to the first time a device is seen, so reinstalling doesn't restart it, and a cached unlocked catalog stops serving its prompts the moment the window closes — including offline. The locked-template prompt now leads with a Pro trial.
* **What's New page** after a minor or major update, with a `freebird.showWhatsNew` opt-out and a **Freebird: What's New** command.
* **Freebird: Set API Key** and **Freebird: Clear Saved API Keys** commands.
* **Anthropic token-usage accounting** (backend). `api/chat.js` now records input, cache-write, cache-read and output tokens per request into `telemetry:usage:{date}`, split by audience (paid / trial / free agent trial / template) and request kind (chat / completion). `backend/scripts/usage-report.js` turns it into cost per request and prompt-cache hit rate — the console's daily totals couldn't show either.
* **Per-country trial and Agent-trial funnel data** in the telemetry (`trial_started`, `agent_trial_*`), plus `byok_message` per backend.

### Changed

* **BYOK API keys moved out of settings into VS Code's secure storage, one per provider.** The old `freebird.apiKey` setting was plaintext in settings.json, synced to every machine by Settings Sync, and shared by every provider — so switching provider overwrote the previous key. A key still in the old setting is migrated automatically on first launch; the setting is deprecated.
* In-extension prices updated to $9.90/month.

### Fixed

* **Free-tier chat ignored a configured BYOK backend.** Chat always went through Freebird Cloud's shared daily quota unless the backend was Ollama, so a free user who had pasted their own key still hit the cloud quota wall. BYOK chat now goes straight to the user's own provider, unmetered.
* **Streamed responses silently lost data whenever a network chunk ended mid-line.** Anthropic, OpenAI-compatible (DeepSeek, Qwen, Kimi, Custom) and Ollama streams parsed each chunk on its own, dropping any line split across two — lost text, and lost tool-call JSON fragments that left a tool call with an empty `{}` input and no error. The same pattern in the backend's `api/chat.js` and `api/fallback.js` affected cloud responses too. All now carry the partial line over to the next chunk.
* Stale copy that said BYOK required Pro.

## \[0.13.6] — 2026-10-01

### Added

* **Agent mode now visually checks AI-generated Mermaid diagrams before reporting them done.** `create_diagram` previously wrote raw Mermaid syntax to an HTML file and opened a preview with no check — a syntax error or a badly overlapping layout shipped straight to you with nothing catching it. A new `verify_diagram` tool renders the diagram to a PNG via [mermaid.ink](https://mermaid.ink) and feeds the image back to the model so it can actually look at the result (and fix-and-retry on a broken one) before telling you it's ready; the rendered image now also shows as a thumbnail in the chat tool card. Diagram source is sent to mermaid.ink, a free third-party rendering service, to make this work — avoid asking for diagrams containing sensitive proprietary details until this has a self-hosted alternative. Covers the default Pro/cloud backend and BYOK Anthropic; BYOK OpenAI/DeepSeek/Qwen and local Ollama models still get the text-only result for now (different vision content-block shape, not wired up yet).

## \[0.13.5] — 2026-09-25

### Fixed

* **The trial-ending reminder (3/2/1 days left) only ever ran once, at extension activation** — so a trial's day-marks were only seen by someone who happened to restart VS Code on exactly the right day. Anyone who just left the same window open for days (common) never got re-checked, and the data confirmed it: the reminder had fired only 3 times in 60 days across every trial started. It now also re-runs every 24 hours for the life of the session, properly disposed on deactivation. The underlying logic is unchanged — still dedupes each day-mark via `globalState`, so this only gives it more chances to actually catch the boundary, not a behavior change for anyone it was already reaching.

## \[0.13.4] — 2026-09-23

### Added

* **Tab completions on the free tier now try Cerebras first, falling back to Gemini.** Cerebras's inference hardware is dramatically faster (2,600+ tokens/second) — a real win specifically for completions, where perceived latency matters most and prompts are already short. Scoped narrowly: free-tier tab completions only, never regular chat, never Pro/Enterprise/trial traffic (already on Claude Haiku). An 8-second timeout (not the usual 30s) means a slow or rate-limited Cerebras request falls back to the existing Gemini path fast enough that a completion never feels slower than before this was added — Cerebras engaging or not is invisible either way. This is a modest paid cost, not a free-tier resource — Cerebras discontinued its permanent free tier in August 2026.
* **`.gitignore`/`.freebirdignore` file exclusion for every agent tool.** Read, write, search, and `@mentions` now all skip files matched by the workspace's `.gitignore` by default (`freebird.agent.respectGitignore`, on by default), plus an optional custom ignore file (`freebird.agent.ignoreFile`, defaults to `.freebirdignore`) for exclusions that don't belong in `.gitignore` itself. Brings Freebird to parity with GitHub Copilot's content-exclusion feature, and closes a real gap where `read_file` had no exclusion checking at all.

### Fixed

* **A shared, non-unique `machineId` was silently colliding many different users into one trial-claim slot and one shared free-tier quota pool.** VS Code returns a known literal placeholder (`"someValue.machineId"`) from `vscode.env.machineId` when telemetry is disabled or restricted — confirmed via Microsoft's own `vscode-extension-telemetry` issue tracker, and directly in Freebird's own production data (one Redis identity had been accumulating activity, across what were almost certainly many different real users, since the day machineId-based quota shipped). Every user hitting this placeholder now gets their own randomly-generated, persisted fallback id instead of colliding with every other such user worldwide.

## \[0.13.3] — 2026-09-19

### Changed

* **The free 7-day Pro trial no longer requires GitHub sign-in.** Telemetry showed that sign-in step alone was losing ~86% of everyone who reached it (43 of 50 declined or failed, over 90 days) — trial-to-paid conversion itself was fine (7 trials, 2 paid), the problem was people never reaching a trial at all. The trial is now gated on the same stable per-device `machineId` already used for the free-tier daily quota, and the sign-in prompt is gone entirely — clicking "Try Pro free for 7 days" starts the trial immediately. This trades some abuse-resistance (machineId resets on reinstall) for removing the friction; accepted at current volume.

### Fixed

* **`trial_started` was double-counted in the daily funnel.** Every real trial start incremented the counter twice — once server-side (`api/start-trial.js`, tied to the actual license write) and once client-side (`trackEvent('trial_started')` after the extension saw a successful response). The client-side call is removed; the server-side count, tied to an actual persisted license, is now the only source.
* **Trial sign-in failures/declines could be lost before their reason was recorded.** These fired right before a user was likely to close VS Code in frustration, and the normal 60-second telemetry batch window meant the *why* (the only diagnostically useful part) could be dropped. They now flush immediately instead of waiting for the batch. (Moot for the sign-in-specific events now that the sign-in step itself is gone, but `trial_start_failed`/`trial_already_used` keep this immediate-flush behavior going forward.)

## \[0.13.2] — 2026-09-14

### Fixed

* **`package.json`'s own quota references were missed in 0.13.1's 20→10 sweep.** The Marketplace listing's short description, two walkthrough step descriptions, and the backend-picker setting's `enumDescriptions` all live in `package.json`, separate from README/source files already checked — the Marketplace card kept showing "20 free AI edits/day" after 0.13.1 shipped. All four updated to 10/day.

## \[0.13.1] — 2026-09-14

### Changed

* **Free tier daily cloud quota cut from 20 to 10 edits/day**, as announced in the README on 2026-09-06. `DAILY_LIMIT` in `backend/api/chat.js` and `backend/api/fallback.js` (tab completions share the same quota) updated to match, along with every user-facing mention of the old limit — README, in-app chat banner, walkthrough, and backend-picker/Ollama-fallback messages. Everything else on Free (unlimited chat, unlimited local/BYOK, project rules) is unchanged.

### Fixed

* **Tab-completion's "Upgrade to Pro" button never fired `upgrade_clicked`.** Unlike the chat panel's identical button, clicking through from the tab-completion quota wall opened the checkout link but didn't track it — undercounting clicks from what v0.13.0's quota-wall fix made the highest-volume, newly-instrumented surface. Now tagged `upgrade_clicked:completion`, matching `quota_wall_shown:completion`.
* **`trial_signin_failed` carried no error detail.** GitHub sign-in (gates the free trial) has a real, non-trivial failure rate with no prior visibility into cause. `signInWithGitHub`'s existing short, bounded, non-PII error messages (expired code, timeout, backend verification failure) are now passed through as the event detail.

## \[0.13.0] — 2026-09-06

### Added

* **Code Hotspots & Contribution Map prompt template.** A fourth built-in template (`src/agent/promptTemplates.ts`) alongside Codebase Cartographer, Security Auditor, and Multi-File Test Engineer — analyzes real git history rather than just the current file tree to surface a file-churn ranking, co-change pairs (files frequently modified together despite no obvious relationship), and a contribution pattern summary, rendered as a Mermaid graph of the strongest co-change relationships. Explicitly checks for shallow clones and thin history up front rather than presenting a partial picture as complete, and bounds analysis to the last 200 commits or 6 months to stay within tool-output limits. `test/prompt-templates.test.js` updated for the new count and id (also surfaced that this test reads from compiled `out/`, not `src/` — a plain `tsc --noEmit` won't update what it sees, `npm run compile` will).

### Fixed

* **Tab-completion quota exhaustion showed a raw `QUOTA_EXCEEDED` error with no upgrade path, and never counted toward `quota_wall_shown`.** Tab completions share the same 20/day cloud quota as chat (`backend/api/chat.js`) but fire far more often — passively, on nearly every keystroke — so they typically exhaust the quota before a user ever sends a deliberate chat message. `completionProvider.ts`'s catch-all error handler showed the same generic "tab completion unavailable" message for every failure type, with a "Configure AI Backend" button rather than an upgrade prompt, and didn't track the event at all — so the one metric meant to explain trial-conversion behavior was undercounting real quota hits from what telemetry showed is the most-used feature (`tab_completion_shown` far exceeds `pro_message` and `quota_wall_shown` on a typical day). `QUOTA_EXCEEDED` specifically now shows "daily cloud AI limit reached... upgrade to Pro for unlimited" with a real Upgrade to Pro button, and tracks `quota_wall_shown` (tagged `completion` in `telemetry:eventDetails` to distinguish from the chat path). Other completion failures (auth, network) are unchanged.

## \[0.12.0] — 2026-08-24

### Added

* **Anthropic prompt caching.** The system prompt sent to Claude Haiku 4.5 (`backend/api/chat.js`/`fallback.js`) is now marked with `cache_control: { type: 'ephemeral' }` instead of being sent as a plain string every call. Workspace tree, project memory, project rules, and tool guidelines are identical across every iteration of an Agent-mode turn and unchanged turn-to-turn within a session — this is real, previously-unclaimed savings (~90% cheaper on a cache hit) flagged back when the agent-loop circuit breaker shipped (0.10.3) but deferred until now.
* **The 3 free built-in prompt templates now route to Claude Haiku instead of Gemini Flash Lite**, gated to keep the cost bounded: free tier gets 1 Haiku-quality template run per day (falls back to Gemini after, never blocked), $3/mo Template Library subscribers get unlimited, Pro/Enterprise/trial unaffected (already always Haiku). Prompted by testing surfacing real hallucination problems on Gemini Flash Lite specifically for these templates — worse than for casual chat, since Codebase Cartographer/Security Auditor/Multi-File Test Engineer are built around citing exact files/lines and are the showcase content the whole Template Library pitch leans on. Shows a one-time upsell nudge pointing at the $3/mo tier when the free daily bonus is used.

## \[0.11.0] — 2026-08-22

### Added

* **Template Library — 33 paid prompt templates on top of the 3 free ones.** Migration & modernization, review & quality, compliance & accessibility, onboarding & docs, infrastructure & DevOps, team & process, framework specialists, release & ops, and testing deep-dives — same structure as the existing free templates (role, prioritized checklist, cite-the-exact-file-and-line, no theoretical padding). Content lives server-only (`backend/lib/templateCatalog.js`, served by new `POST /api/templates`) since a VS Code `.vsix` ships fully readable — bundling paid content client-side the way the 3 free templates are would make it trivially extractable. New `hasTemplateLibraryAccess()` in `backend/lib/license.js` grants access two ways: bundled free for anyone with an active Pro/Enterprise/Team/trial license (`isLicenseActive()`), or via a standalone `plan: 'templates'` purchase — deliberately excluded from `isLicenseActive()`'s own plan whitelist, so a templates-only purchase can never grant Pro chat/cloud-edit access. New `freebird.templateLicenseKey` setting and `Freebird: Activate Template Library License` command for the standalone path. The chat panel's prompt-template picker now shows locked paid items (with a buy/activate prompt) rather than only the free ones, and a new 📚 icon in the chat panel's top bar (plus a welcome-screen entry) makes the whole catalog discoverable without needing the command palette.

## \[0.10.3] — 2026-08-19

### Fixed

* **Agent mode could grind through all 15 iterations retrying the same failing tool, at real cost.** Found via the new `model_used`/`tool_error` telemetry (added in 0.10.2): Anthropic Console showed a ~63:1 input:output token ratio for a burst of Pro traffic, and `telemetry:errors` for the same window showed `tool_error:run_command`/`tool_error:read_file` repeating heavily — up to ~19 failures in a single ~60s flush. Root cause: a tool failing doesn't stop the agent loop, and every retry resends the entire growing conversation history (system prompt, tool schemas, every prior tool result) with no prompt caching on the Anthropic path, so a stuck loop compounds in cost as fast as it does in iterations. Added a circuit breaker to both agent loops (native tool-calling and the Ollama text-parsed fallback): 3 consecutive tool failures within one turn now stops the turn with a clear explanation instead of continuing to `MAX_ITERATIONS`. One or two failures followed by a successful recovery — normal, healthy agent behavior — isn't affected. New `agent_circuit_breaker_engaged` telemetry event to track how often this actually triggers.

## \[0.10.2] — 2026-08-17

### Added

* **Telemetry for features that previously had none.** Prompted by a dashboard review that showed 66 unique sessions but only single-digit chat/cloud-edit activity, with no visibility into where the rest of that usage was going. Added: `tab_completion_shown` (ghost-text completion had zero telemetry at all — a fully ambient, silent feature running for every user on every keystroke pause); `share_created` / `share_failed` / `share_license_required` for Share Selection; `rules_loaded` (fires wherever `.freebird/rules.md` is actually injected into a prompt — chat and both Agent-mode loops) and `rules_viewed` for the `/rules` command; `model_used` (the model id from `X-Model-Used`, so the Anthropic→Gemini fallback rate for Pro is now visible — lands in Redis as `telemetry:eventDetails:{date}` under `model_used:<id>`, no dashboard change needed to read it directly). New event names also added to `dashboard.js`'s Feature Popularity allowlist, which only charts events it's explicitly told about.

## \[0.10.1] — 2026-08-15

### Fixed

* **Cloud chat could appear to "pause with no output" on a slow-but-working response.** Two compounding issues in the free/cloud chat path: (1) `CloudProvider`'s request timeout was 30 seconds — too tight for a legitimate slow response, not just a genuinely hung one — so it could abort a reply that was still actively streaming in; (2) when that happened, the error handler in `runFreeChat` *overwrote* the response instead of appending to it, so a mostly-complete answer would visibly vanish and get replaced by a generic error message. If that error scrolled out of view or was easy to miss, the net effect looked exactly like the turn produced nothing at all — reported by a user as the chat occasionally pausing until they sent another message, which just started a fresh turn and worked normally, masking that the previous one had silently failed. Fixed by raising the timeout to 90s and making the error handler append to whatever had already streamed in rather than replace it.

## \[0.10.0] — 2026-08-15

### Added

* **Share a Selection with a colleague (Pro).** What "team collaboration" in the README's pricing line actually turned out to mean once we dug into it: not shared repo access, a scoped way to hand someone a link to just the code you selected. New `Freebird: Share Selection` command (editor context menu or command palette) posts the selection to a new `backend/api/share.js`, which stores it in Redis for 14 days behind an unguessable id and serves a plain, read-only HTML page — no Freebird install or repo access needed to view it. Gated behind an active Pro/Enterprise/Team/trial license (same `isLicenseActive()` check as chat.js), rate-limited per license (30 shares/day) and capped at ~60KB per share to keep it from becoming a free, unbounded paste service. All rendered fields are HTML-escaped (`backend/lib/htmlEscape.js`) before hitting the page — this stores arbitrary user-submitted text and serves it back as HTML, so a missed escape there would be stored XSS, not a display bug.
* **Project rules — `.freebird/rules.md`.** A user-authored conventions file, distinct from the agent's own `.freebird/memory.md`: Freebird only ever reads it, never writes or deletes it, and it's loaded into both plain chat and Agent mode (memory.md is Agent-mode-only, since Agent mode itself is Pro). Takes precedence over memory.md when the two conflict. New `/rules` command shows what's loaded.
* **Related Locations — lightweight next-edit awareness (Pro).** Not Cursor's trained next-edit-prediction model (out of scope without a custom-trained model of our own) — a prompt-level approximation instead: a new `flag_related_locations` tool the agent can call once, near the end of a turn, when it notices specific unedited locations that likely need the same change (another call site, a test, a doc). Renders as its own tool card, styled distinctly from generic tool output (full opacity, no height clamp) since it's meant to be read in full, not skimmed as a receipt.
* **Model-tier transparency.** Free-tier responses are now tagged in the chat panel with the model that actually answered (e.g. "Gemini 3.1 Flash Lite") — previously the backend already computed this (`X-Model-Used` response header) but never surfaced it to the extension. The quota-wall upgrade prompt now names the free-tier model explicitly instead of a generic "full Gemini Flash model" line.

### Changed

* **Pro/Enterprise/trial cloud requests now route to Claude Haiku 4.5 by default**, not Gemini 3.6 Flash — confirmed cheaper (~$0.80/M input vs. ~$1.50/M) and higher quality for coding output. New `backend/lib/anthropicModel.js` mirrors `geminiModel.js`'s fallback-chain pattern; `chat.js` and `fallback.js` try Anthropic first for unmetered traffic and fall back to Gemini automatically if Anthropic is unreachable or `ANTHROPIC_API_KEY` isn't set, so a paying user never hard-fails because one upstream provider is down. Free tier is unaffected (still Gemini Flash Lite).

### Docs

* **README: fixed an inaccurate pricing claim, in two layers.** "$6/month for unlimited multi-file editing and team collaboration" implied Team was part of Pro — it isn't, Team is a separate $25/month (5 seats) subscription with its own Stripe price, and the extension itself blocks non-Team licenses from seat management with an explicit "Team plan only" warning; Team now has its own section (it was previously fully built and working — `backend/api/team-seats.js`, `Freebird: Manage Team Seats` — but undocumented anywhere in the README). Deeper than that: what "team collaboration" was actually meant to convey (sharing a snippet with a colleague without exposing the whole codebase) didn't correspond to *any* existing feature, Team seats or otherwise — see Share a Selection above, now built for real.
* **README: AI tab completion (ghost-text, `src/inline/completionProvider.ts`) added to the feature list and comparison table** — a real, already-shipped capability that was invisible to exactly the audience (Cursor/Copilot switchers) who'd look for it.
* **README: fixed several stale "Gemini Flash" references** now that Pro runs Claude Haiku 4.5 — the model table, the Free vs Pro table, and the Privacy section (which now separately discloses that Pro/unmetered calls go to Anthropic under Freebird's own account, same trust model as the existing Gemini disclosure).
* **README: repositioned the DeepSeek BYOK callout.** It previously sat directly beneath the Free vs Pro pricing table, immediately steering a hesitating buyer toward a free workaround right after the paywall pitch. Folded into the "Bring Your Own Keys" feature section instead, where it's contextually relevant without being the first thing after the ask.
* **README: removed a published internal `<!-- TODO(screenshots) -->` comment** (and three dead commented-out image tags) left in the shipped file since prompt templates were documented — not a fabricated fix, just no longer exposing internal planning notes in a public file while real captures are still pending.
* **README: "Why Freebird" comparison table** — fixed a confusing row ("Cloud edits throttled | ✅" for competitors, where a checkmark could read as a positive) and added an "Open source (MIT)" row, a real structural differentiator vs. Cursor that was previously only mentioned in the License section at the very bottom.

### Test coverage

* Added `test/rules.test.js` (mirrors `memory.test.js`'s conventions for the read-only rules.md sibling), `test/anthropic-fallback.test.js` (mirrors `gemini-fallback.test.js` for the new Anthropic fallback chain), and `test/share-escape.test.js` (the HTML-escaping helper behind Share Selection's public view page — pulled into its own dependency-free `lib/htmlEscape.js` specifically so it's testable without a live Redis connection). 239/239 checks pass.

## \[0.9.7] — 2026-07-31

### Docs

* New headline pitch: "Run full codebase security audits, architecture mapping, and technical debt analysis with Agent mode — try free for 7 days, no card needed."
* Added a real, rendered screenshot of the Codebase Cartographer's Mermaid.js dependency diagram (from a live run against this repo) to the "See It in Action" section.

## \[0.9.6] — 2026-07-31

### Added

* **Mermaid diagram rendering in the chat panel.** ```mermaid fenced code blocks now render as real diagrams (via a vendored `mermaid.js`), not raw text — only once a block is fully streamed in, to avoid trying to render incomplete/invalid syntax mid-response.
* **Trial reminders.** One-time toast nudges at 3/2/1 days left on a Pro trial, plus a graceful one-time toast once it's expired. The trial's last day and post-expiry state also get a persistent chat-panel banner (not just a dismissible toast, since that's the highest-stakes moment to miss) with a direct upgrade action.
* **First-time Agent-mode explainer**: before your first-ever Agent mode turn, a one-time message explains the difference between `search_code` (exact/keyword, like grep) and semantic search (finds code by meaning), with a concrete example of when to use each.
* **Contextual multi-file Pro CTA**: free-tier users referencing 2+ files in one message (via `@mention`) now see a specific "that's Agent mode" card instead of a generic upgrade prompt — tied to the thing they just tried, not shown out of context.

### Fixed

* **`resolveMentions` left a double space** when removing an `@mention` from the middle of a sentence (`.trim()` only strips leading/trailing whitespace, not internal gaps). Found via our own Multi-File Test Engineer prompt template, run against this repo.
* **Tab completion and inline edit used the wrong identity for quota tracking** — `getSessionId()` (resets every VS Code restart) instead of the stable `getMachineId()` the main chat panel already used, meaning quota tracking for those two features could reset on every relaunch.
* Checkpoint cards get a stronger visual treatment (accent color, icon) and a first-time explainer, since testing showed the safety-net feature was easy to miss entirely — it wasn't mentioned anywhere in onboarding.

### Changed

* Prompt templates now say up front that they're thorough by design (can take a couple of minutes) rather than looking hung.
* Strengthened the Codebase Cartographer template's Mermaid instruction after testing showed a weaker model would draw ASCII art instead of real Mermaid syntax if the instruction wasn't explicit and example-backed.
* README: new "Safe by Design, Not Just 'Trust the AI'" section leading with checkpoints and semantic search as the actual differentiator, instead of burying them in feature bullets.

### Test coverage

* Added `test/auth-token.test.js` (19 checks — token signing/verification, tampering, expiry, fail-closed behavior), `test/memory.test.js` (13 checks — project memory read/write/truncation/clear), and `test/context-builder.test.js` (9 suites — active-file context, `@mention` resolution, the double-space fix above). 207/207 checks pass.

## \[0.9.5] — 2026-07-30

### Security

* **Fixed a command injection vulnerability in the `search_code` agent tool.** The tool built a `ripgrep` invocation as a concatenated shell string and ran it via `child_process.exec`, with incomplete escaping on the search query and no escaping on the file-pattern argument. `search_code` runs without a user-approval prompt (unlike `write_file`/`edit_file`/`run_command`), so this was reachable without any confirmation step. Fixed by switching to `execFile` with an explicit argument array, which never invokes a shell — arguments are passed as literal values regardless of their content, closing the injection vector entirely rather than trying to escape it correctly. Found via our own Security Auditor prompt template, run against this repo. Upgrade is strongly recommended.
* Hardened `/api/dashboard`'s auth check (backend, no extension update needed) to fail closed rather than open if `DASHBOARD_PASSWORD` were ever left unset, and to use a timing-safe credential comparison.

## \[0.9.4] — 2026-07-28

### Improved

* **Error telemetry now carries a bounded detail classifier.** `api_error` tags the error's `code` (e.g. `AUTH_REQUIRED`, `OLLAMA_UNREACHABLE`, `UPSTREAM_ERROR`), and `tool_error` tags which tool action failed (e.g. `write_file`, `run_command`) — never raw error messages, tool output, or file paths. Investigating today's error cluster required manually decoding Redis timestamps and cross-referencing Vercel logs by hand; a repeat is now directly attributable from the dashboard.
* Backend: fixed `/api/chat` and `/api/fallback` occasionally failing with a 504 after ~10 seconds — `vercel.json` capped function duration at 10s while the code itself waits up to 30s on Gemini, so any response that took longer than 10s was force-killed by the platform regardless of the code's own timeout. Raised the cap to cover the existing 30s upstream timeout with margin.

## \[0.9.3] — 2026-07-27

### Docs

* Fixed the static VS Marketplace badge, stuck on v0.9.1 through two subsequent releases — it's manually bumped on each release, and the last two bumps missed it.
* Kimi K3 and Custom Provider now referenced in the README's top keyword line (before the hero gif), not just deep in the feature/setup sections.
* Added `kimi`, `openrouter`, `custom llm`, and `prompt templates` to `package.json` keywords (VS Marketplace/Open VSX search tags) and matching GitHub repo topics — none of the v0.9.0 additions (Kimi K3, Custom Provider, prompt templates) were previously discoverable via tag/topic search.

## \[0.9.2] — 2026-07-27

### Fixed

* **The upgrade banner wasn't showing for most free users.** `#upgrade-banner` defaults to
`display:none` in CSS, and the only thing that ever un-hides it (a `license-status`
postMessage) was sent exclusively from `refreshStatusBar()` at extension activation — before
the webview actually exists for most users, since VS Code lazily creates it only when the
sidebar is first shown, and `post()` silently drops messages sent to a nonexistent view. So
the banner stayed hidden for anyone whose first panel-open happened after activation (i.e.
nearly everyone) until some unrelated action happened to call `refreshStatusBar()` again. Now
sends license status the moment the webview actually resolves, not just at activation.

### Added

* **"Freebird: Try Multiple File Editing"** command — delegates straight to the existing
`freebird.startTrial` flow, tracked separately (`try_multifile_command_used`) so adoption of
this specific entry point is visible apart from other trial starts.
* **One-time onboarding nudge toward Agent mode.** Free-tier users now see, once, right after
their first inline edit: "Want to edit multiple files at once? Try Pro — Agent mode edits
across your whole codebase. Free for 7 days, no card." with a direct trial-start action.

## \[0.9.1] — 2026-07-27

### Fixed

* **Ollama-unreachable cooldown extended 60s → 10 minutes.** The v0.8.11 fix capped `ollama_fallback` retries/telemetry to once per cooldown window instead of once per keystroke, but 60s still let a long active-typing session with Ollama down generate dozens of events (one per elapsed minute). "Ollama isn't running" almost never resolves itself mid-session, and fallback is already silent after the one-time notification, so a longer window costs nothing in UX while meaningfully cutting residual event volume and wasted cloud calls.
* README: static VS Marketplace badge (was a dynamic `vsmarketplacebadges.dev` badge that could show a stale cached version on some registries) and Kimi K3 / Custom Provider added to the headline comparison tables, Bring Your Own Keys section, and Privacy section — previously only mentioned in the model-picker table and setup steps.

## \[0.9.0] — 2026-07-27

### Added

* **Kimi K3 as a BYOK backend** — Moonshot AI's 2.8T-parameter frontier model with a 1M token
context window, via their OpenAI-compatible international endpoint. Defaults to `kimi-k3`
(latest); set `freebird.model` to `kimi-k2` for the previous generation instead. Free, like
every other BYOK backend since v0.8.9.
* **Custom Provider backend** — point Freebird at any OpenAI-compatible API (OpenRouter,
Together, Groq, self-hosted vLLM/LM Studio, etc.) via two new settings, `freebird.customBaseUrl`
and the existing `freebird.model`. Unlike every other BYOK provider there's no sensible
universal default here, so both are required and throw a clear, specific error if left unset
rather than silently failing. The Configure AI Backend flow prompts for both when this
backend is selected.
* **Built-in prompt templates** — `Freebird: Use Prompt Template` populates the chat input
(doesn't send automatically) with one of three starting-point prompts: **Codebase Cartographer**
(architecture map + a Mermaid.js dependency diagram, pairs well with a large-context model like
Kimi K3), **Security Auditor** (cited, concrete findings only — no theoretical padding, and
explicitly told not to alter functional logic while fixing an issue), and **Multi-File Test
Engineer** (finds untested code paths, matches the project's existing test conventions).

### Changed: quota wall

* **Simplified to one message instead of two.** Removed the separate "power user" quota-wall
variant (15+ edits in a session) — now that the free trial is front-and-center in every
version of this wall, the segmentation wasn't steering people toward meaningfully different
actions anymore, just different framing, and it had already started drifting out of sync
with the standard variant after a copy update only one of the two received.
* **New copy**: "You've flown 20 miles today! ✈️ Upgrade to Pro for $6/month for unlimited
cloud edits, or switch to your local Ollama endpoint to keep coding completely free." — states
both real options in one place, instead of Ollama being a small link buried in the footer.
Added a direct "Switch to local Ollama" button alongside the existing trial/upgrade buttons.

## \[0.8.12] — 2026-07-26

### Added: telemetry for silent trial-start failures

* **`freebird.startTrial` had three exit paths that recorded nothing** — declining the sign-in prompt, GitHub sign-in failing/timing out, and the backend rejecting the trial for any reason other than "already used." A user could click the free-trial CTA and, from telemetry's perspective, vanish without a trace: no way to tell a declined prompt from a broken backend call. Surfaced by today's dashboard showing `announcement_cta_clicked: 1` with zero corresponding `trial_started`/`trial_already_used`/`github_signed_in` anywhere in the same day's data.
* Added `trial_signin_declined`, `trial_signin_failed`, and `trial_start_failed` events at those three exit points. Also added the existing-but-previously-untracked-on-the-dashboard `trial_already_used` to the dashboard's Feature Popularity list, alongside the three new events.
* Minor: removed a stale TODO comment in `src/auth/github.ts` referencing OAuth App setup that was already completed (`GITHUB_CLIENT_ID` has been a real value, not a placeholder).

## \[0.8.11] — 2026-07-25

### Fixed: `ollama_fallback` telemetry spam (and wasted cloud calls) from tab completion

* **Inline tab completion calls `getProvider()` on every debounced keystroke (~350ms).** For users on the `ollama` backend with Ollama not actually running, every one of those calls attempted a connection, failed fast, fired an untracked `trackEvent('ollama_fallback')`, and silently made a real cloud completion call as the fallback — turning one genuine outage into hundreds of telemetry events (and hundreds of wasted cloud calls) in a single editing session. Surfaced by today's telemetry: 311 `ollama_fallback` events from only 5 unique machines.
* `FallbackProvider` now caches "Ollama unreachable" for 60 seconds after the first failure. Within that window, requests skip straight to cloud without re-attempting the connection or re-firing telemetry; it retries automatically once the window elapses. `notifyFallback()`'s existing once-per-session UI notification is unaffected.
* README: moved the inline-edit demo gif to the top of the page as the hero image (replacing the static banner), and removed the now-duplicate copy further down.

## \[0.8.10] — 2026-07-25

### Docs

* Fixed a broken README banner image (pointed at a demo.gif that was never added) and added a real inline-edit demo gif.
* Extension is now published to Open VSX via CI, alongside the VS Code Marketplace.

## \[0.8.9] — 2026-07-25

### Fixed: the free-edit counter (important)

* **A leftover client-side counter capped clean usage at 5 edits/day**, even though the free tier is, and always advertised, 20/day. After 5 edits it silently rerouted requests through an Ollama-fallback path — surfacing "Ollama is not reachable" warnings to users who never installed Ollama. The quota display ("4 free edits left" after one edit) came from the same stale counter. All of this is gone: the server is now the single source of truth (`X-Quota-Remaining` header), the UI shows the real server-reported remaining count, and Ollama is only ever tried when you actually chose the Ollama backend.

### Changed: BYOK is now free for everyone

* **Bring-your-own-key backends (Anthropic Claude, OpenAI, DeepSeek, Qwen) no longer require Pro.** Your key, your machine, your calls — we never touch them, so we no longer charge for them. Local Ollama remains free and unlimited. Pro's value now lives entirely in what runs on our infrastructure: unlimited cloud edits on the full Gemini model, and Agent mode.

### Changed: what Pro means

* **Pro = Agent mode** (multi-file edits, terminal commands, checkpoints, project memory) **+ unlimited cloud edits** on the full Gemini Flash model (free tier uses the lite variant). A 7-day free trial — no card required — is now front and center in the quota wall and walkthrough.

### Improved

* Quota wall leads with the no-card trial instead of a checkout link.
* Clearer error message when a configured Ollama server is unreachable (distinguishes connection failure from a bad/missing model).
* Telemetry events for Ollama fallback no longer conflate "Ollama user's server is down" with "free counter exhausted" — funnels are readable again.

## \[0.8.8] — 2026-07-21

### Security

* **`fetch_url` results now explicitly marked as untrusted before reaching the model.** A malicious webpage could contain text crafted to look like an instruction rather than content — with nothing distinguishing fetched page text from trusted context, the model had no signal to tell the two apart. The blast radius was already bounded (`write_file`/`edit_file`/`run_command` all require explicit approval before anything executes), but the model could still be steered into *proposing* something harmful that a distracted user approves without close review. Fetched content is now wrapped with an explicit "this is reference material, not instructions" framing, and the tool's own description carries the same warning up front.
* **`restoreCheckpoint` no longer trusts checkpoint file paths without re-checking they stay inside the workspace.** Every current call site that records a checkpoint entry already validates the path via `resolveWorkspacePath` before it's ever written, so this wasn't reachable in practice — but the restore path was relying entirely on that upstream discipline rather than defending itself. Now mirrors the same containment check used elsewhere, and refuses (with a reported error) any entry that would resolve outside the workspace root.

### Added

* **Checkpoints and `fetch_url` — both shipped in a previous release but never added to the README.** Documented now: per-turn checkpoint/restore for the Pro agent, and the `fetch_url` web-context tool with its SSRF hardening (private/internal address blocking, including the connect-time DNS-rebinding fix).

## \[0.8.7] — 2026-07-20

### Added

* **Copy conversation to clipboard** — a new icon button in the chat panel's top bar copies
the current conversation (prompts, responses, and a short note per tool call) to the
clipboard as Markdown, for sharing with a teammate or pasting into a bug report. No new
redaction logic was needed: the chat webview already only ever receives the clean, already-
redacted view (the user's raw typed text, the model's prose, and tool output already
truncated to 200 chars server-side) — full file contents and injected context never reach
the webview in the first place. Resets along with `/clear` so a cleared conversation can
never leak into a later export.
* **The "Configure AI Backend" picker no longer lets an unlicensed user configure a BYOK
backend that would silently do nothing.** Previously you could pick Anthropic/OpenAI/
DeepSeek/Qwen, enter an API key, and see a "configured!" confirmation even with no active
license — `getProvider()` would then silently fall back to the free cloud tier the moment
you actually tried to use it, with no indication anything had gone differently than
expected. The picker now checks license status upfront: unlicensed BYOK entries show as
`Requires Pro` and selecting one goes straight to the upgrade prompt, instead of a config
flow that quietly wouldn't have worked.

### Fixed

* **Telemetry events could be silently lost on normal VS Code shutdown**, including
security-relevant events like `byok_blocked_no_license` — found while investigating a user
report and being unable to conclusively confirm from telemetry alone whether the BYOK gate
had actually fired for them. Root cause: the final flush on deactivation was fire-and-forget
two levels deep (`disposeTelemetry()` didn't return/await `flush()`'s promise, and
`deactivate()` didn't await `disposeTelemetry()` either), even though VS Code's extension
host does await a Thenable returned from `deactivate()` — that existing mechanism just
wasn't wired up. Now properly awaited end to end. Doesn't help on a hard crash/force-kill
(deactivate never runs at all in that case) — durable crash-resilient telemetry would need
persisting the pending queue, which is a bigger change than this fix; not doing that now.

## \[0.8.6] — 2026-07-15

### Added

* **Per-turn checkpoints for the Pro agent.** Every Pro chat turn that creates, edits, copies,
or downloads a file now gets a "Checkpoint saved" card with a Restore button, letting you
revert every file that turn touched back to its state before the turn — the agent already
lets the AI write/edit/run commands across a workspace with only a single approve/reject
gate per tool call, and until now there was no way to undo a turn afterward beyond your own
git history. Only the four tools that directly mutate file content are covered; a turn that
also ran a shell command or `git push` is explicitly labeled "can't be undone by restore"
rather than silently pretending to cover it. Checkpoint data lives in per-workspace extension
storage (not your repo), capped at the last 20 turns.
* **`fetch_url` agent tool** — the agent can now read a webpage's content directly (docs,
articles, a URL you paste in) instead of only being able to search your own codebase.
Returns extracted plain text (HTML/scripts/styles stripped), not raw markup.

### Security

* **`fetch_url` blocks requests to private/internal addresses** (localhost, LAN ranges, and
the `169.254.169.254` cloud-metadata endpoint that's a classic SSRF target), checked at the
same DNS resolution Node uses to actually open the connection — not a separate upfront
lookup, which would leave a window for a DNS-rebinding bypass. Literal IP hosts (e.g. a URL
that's already `http://169.254.169.254/...` with no hostname to resolve) are checked
directly for the same reason: Node never calls a custom DNS resolver when there's nothing to
resolve, so that path needed its own explicit guard — found via testing against the real
network, not just unit tests, after the initial version relied solely on the DNS hook.

## \[0.8.5] — 2026-07-11

### Fixed

* **`api_error` telemetry fired unconditionally, before checking whether the failure was
actually expected.** A quota-exceeded response (429 — someone hit their daily cap, working
exactly as intended), an auth-required response, and a rate-limit response all got counted
as generic "errors" alongside genuine unexpected failures, on top of each already being
tracked under its own specific event. This made completely normal daily quota hits look like
production errors in the dashboard, even when Vercel's own logs showed nothing but expected
429s. Now `api_error` only fires for the actual catch-all/unexpected case; `IP_RATE_LIMITED`
gets its own `rate_limited` event instead of silently falling into the generic bucket.
* **`byok_blocked_no_license` telemetry was a raw fire-count, not a meaningful daily signal** —
tab completion re-triggers the BYOK gate on every keystroke pause, so one person typing
continuously with an unlicensed BYOK backend configured could rack up dozens of these events
in a single sitting. Now deduped to once per identity per day (same pattern as the other
`_unique_*` metrics), so the number actually reflects "how many people hit this today," not
"how many keystrokes triggered it."
* **Dashboard's "Unique Machines" KPI was silently wrong** — it summed each day's `_unique_machines`
count across the selected window, which double/triple/N-counts anyone active on more than one
day (a machine active daily for 14 days contributed 14, not 1). Now computed as a true
deduplicated count via `SUNION` across the per-day `telemetry:machines:{date}` sets — the
number now actually means what the label says. Falls back to the old (now-labeled) sum
estimate if the union query fails for any reason, rather than showing nothing.

## \[Unreleased]

### Added

* **Country tracking** — `telemetry:countries:{date}` hash, sourced from Vercel's own
edge-set `x-vercel-ip-country` header (not client-reported, can't be spoofed the way a
client-supplied field could). Same mechanism the (since-reverted) PPP pricing feature used,
here purely observational — no pricing impact. Dashboard now shows a distinct-country count
and per-country session breakdown for the selected window, useful both for understanding
where usage is coming from and as evidence of genuine international reach.
* **Dashboard: "Days Since Last Paid Conversion" KPI and a "Growth Toward 10,000" section** —
scans the loaded window for the most recent `pro_subscribed` event, and computes a
week-over-week active-machine trend (via the same `SUNION` dedup approach as the Unique
Machines fix) with a linear projection toward 10,000 unique machines. Deliberately labeled
as a rough estimate in the UI itself, not just explained once elsewhere — compares weekly
*active* machines (a returning user counts in both windows, so it's not a pure new-installs
rate) and assumes the current trend holds linearly, which growth rarely does around a launch
spike. Requires a 14d+ window to compute; shows a clear "not enough history yet" message
otherwise rather than a misleading number.

### Critical fix

* **Free-tier quota could overshoot its cap under concurrent requests — the actual cause of
users reporting a quota reading of 21 instead of capping at 20.** The old logic read the
current count, made the (multi-second, for a streaming chat response) AI provider call, and
only incremented *after* success. That left a race window spanning the entire round-trip:
two nearly-simultaneous requests from the same identity (a double-click, two chat panels
open, a client retry) could both read the same stale count, both pass the `< 20` check, both
succeed, and both increment — overshooting the cap. Worse, this was trivially exploitable:
firing many requests in parallel while under the limit could let all of them slip past the
check before any single increment landed, getting far more than 20 for free with no
technical sophistication required.
* Fixed by extracting the quota logic into **`backend/lib/quota.js`** (previously
near-duplicated between `chat.js` and `fallback.js`) using an **atomic reserve-then-refund**
pattern: increment first (before any slow work), check the result, and refund the
reservation if it's over the limit or if the AI provider call itself fails. `INCR` is atomic
per-key even inside a non-atomic Redis pipeline, so reserving before the slow work closes
the race window entirely — no request can be counted twice, and no request is ever charged
for quota it didn't actually get served for.
* 7 new tests (`test/quota-race.test.js`) that actually fire 30 concurrent requests at the
real quota logic against a mock Redis client with realistic artificial latency (without
that latency, a single-threaded test would never interleave concurrent calls and would pass
regardless of whether the underlying code was actually race-free) — verifies exactly 20 of
30 succeed, the rest are blocked, the final stored count is exactly 20 (not 21+), and that
both blocked and failed-upstream requests are correctly refunded rather than leaking quota.

## \[0.8.4] — 2026-07-10

### Critical fix

* **Free-tier chat and fallback were down (502s) — Gemini deprecated the models we were using.**
`gemini-2.5-flash` (chat.js, health.js) and `gemini-2.0-flash` (fallback.js) both stopped
working — Google's own changelog confirms `gemini-2.0-flash` was shut down June 1, 2026, and
production logs showed `gemini-2.5-flash` returning 404 "no longer available" as of July 9,
2026, ahead of whatever official date is eventually published. Also caught before it ever
shipped: the semantic search embedding proxy (built earlier this session, not yet deployed)
was built against `text-embedding-004`, also already shut down per Google's changelog —
switched to `gemini-embedding-001` before this ever went live.

### Added — safety net against this recurring

* **`backend/lib/geminiModel.js`**: a single source of truth for which Gemini model(s) to
use, with an automatic fallback chain (`gemini-3.1-flash-lite` → `gemini-2.5-flash-lite` →
`gemini-2.5-flash`). `chat.js` and `fallback.js` now go through this instead of a hardcoded
model string each — a single model's deprecation no longer takes the whole tier down; a
404 on one candidate automatically tries the next before failing the request. Only retries
on 404 (model gone) — a 429 (rate limit) or 5xx isn't retried across models, since switching
models won't fix those. Responses include an `X-Model-Used` header so a fallback engaging
in production is visible, not silent.
* **`health.js` rewritten to check every candidate in the chain, not just the primary** —
returns `degraded` (502, non-2xx) the moment the *primary* model fails even while a fallback
is quietly covering for it, so the existing "alert on non-2xx" UptimeRobot config catches a
model going down immediately, not only once the entire fallback chain is exhausted. Also
reports `backupsRemaining` so you can see the safety margin shrinking before it hits zero.
* 4 new tests (`test/gemini-fallback.test.js`) covering: primary success (no fallback
triggered), primary 404 → correctly advances to the next candidate, primary 429 → correctly
does NOT retry across models, and full exhaustion when every candidate fails.
* **Lesson for next time:** hardcoded model IDs are a production liability with Gemini's
current deprecation cadence (multiple forced migrations within months of each other per
Google's own release notes) — worth periodically checking `ai.google.dev/gemini-api/docs/deprecations`
even with this safety net in place, since the chain only has 3 candidates before it's
genuinely out of runway.

### Added

* **Codebase semantic search** — new `search_codebase_semantic` agent tool alongside the
existing regex-based `search_code`, so the agent can find conceptually related code even
when the query words don't literally appear (e.g. "where do we handle auth expiry" finds
the right file even if it never says "expiry"). Architecture, deliberately kept cheap:
  - **No hosted vector database.** Embeddings are stored locally per-workspace
  (`.freebird/codeindex.json`) and searched via brute-force cosine similarity — completely
  fine at single-repo scale, and means code never leaves the user's machine except for the
  one API call needed to compute each embedding.
  - **Three embedding backends, mirroring the existing chat backend routing**: Ollama
  (`nomic-embed-text`, local, always free), cloud (Gemini `gemini-embedding-001`, proxied
  through the same `GEMINI_API_KEY` chat already uses — no new env var), and OpenAI BYOK
  (gated behind an active license, same rule as `getProvider()`'s BYOK gate).
  - **Incremental, not a full rebuild every time**: a content-hash check skips re-embedding
  unchanged files; a file-save watcher keeps the index current automatically once one
  exists. Indexing is opt-in by use (first `search_codebase_semantic` call, or
  `Freebird: Build Codebase Index`) — not a cost every workspace pays on activation whether
  or not the agent is ever used.
  - New `backend/api/embed.js`: much more generous daily limits than chat (embeddings cost
  roughly two orders of magnitude less per token, and indexing is a one-time-per-file cost,
  not per-message) — still unmetered for an active Pro/Team/Enterprise/trial license.
* 9 new tests (`test/chunker.test.js`, `test/vector-math.test.js`, `test/index-store.test.js`)
covering chunking edge cases, cosine similarity math, and the store's persistence/dedup
behavior — all pure logic, no vscode mock needed for these three.

## \[0.8.3] — 2026-07-09

### Security

* **Fixed: BYOK backends had zero license check — any free user could bypass the entire
paywall via a settings dropdown.** `getProvider()` returned `AnthropicProvider`/
`OpenAIProvider`/`DeepSeekProvider`/`QwenProvider` directly with no check that the user
held an active Pro/Team/Enterprise license, despite the README stating "All BYOK models
require Pro." This affected all four call sites that route through `getProvider`: inline
edit, tab completion, `/commit`, and the Pro chat path — meaning a free user could set
`Freebird: Backend` to `openai`, supply their own API key, and get fully unmetered,
unlimited use with no subscription, no quota, and no spoofing required. Fixed by gating
BYOK backends behind a synchronous cached license check (`getCachedLicenseStatus`) at the
single `getProvider()` choke point; unlicensed users now transparently fall back to the
free cloud tier with a one-time explanatory notification instead of silently getting BYOK
for free. This was surfaced by telemetry showing users on the `openai` backend without a
way to confirm they were actually licensed.
* Dashboard: removed `ollama_fallback` from the error classification — it's a normal
quota-exhaustion routing event, not a failure, and was making the error count look
alarming for what's actually a sign of real usage. Added `byok_blocked_no_license` to
Feature Popularity so the fix above is measurable going forward.

### Added

* **First committed test suite** (`test/`, run via `npm test`) — this repo had zero
automated tests until now, which is exactly how both the BYOK gap above and the
12-day chat-panel outage (see v0.8.0 below) shipped and went unnoticed. Covers:
  - A permanent regression guard on `media/chat.html`'s inline script actually parsing
  (the exact bug class that broke chat for 12 days — a syntax error anywhere in that
  one `<script>` tag silently kills every handler in it)
  - The BYOK license gate, against 5 scenarios (unlicensed, rejected license, active
  Pro, active trial, and a sanity check that Ollama was never wrongly gated)
  - License status parsing across every plan type (pro/team/enterprise/trial) plus
  fail-closed behavior on server errors
  Tests run against the actual compiled output in `out/`, not a re-implementation of
  the logic, using a minimal committed `vscode` mock (`test/mocks/vscode.js`) — not a
  full test framework, since the suite is still small enough not to need one yet.

## \[0.8.2] — 2026-07-09

### Added

* **Self-serve 7-day Pro trial** — replaces the old "email the founder" trial
request with a one-click "start a 7-day free trial" link in the quota wall.
Gated on GitHub sign-in (same identity used for free-tier quota) so a trial
can only be claimed once per GitHub account; no manual key copy/paste — it
activates immediately. Trial licenses are fully unmetered (like Pro) until
they expire, then automatically stop working with no cron job needed.
Tracked in the conversion funnel as a new `trial_started` stage between
"quota wall shown" and "subscribed".

## \[0.8.0] — 2026-07-07

### Critical fix

* **Chat panel has been completely non-functional since v0.6.10** — two unescaped
apostrophes inside single-quoted JS strings (`You're a serious Freebird user`, `You're
clearly getting real value from Freebird`, both in the quota-wall messaging) broke the
entire inline `<script>` block's parse, silently killing every event handler in the chat
webview. Nothing renders, nothing throws a visible error, sending a message just does
nothing. This has been live since v0.6.10 and shipped in every version through v0.7.4.
Inline edit (a separate code path) was unaffected. Fixed by escaping both apostrophes;
verified the whole script block now parses cleanly.

### Security

* **GitHub sign-in replaces spoofable machine ID for free-tier identity** — the previous
identity (`vscode.env.machineId`, self-reported in the request body) could be reset or
spoofed by resetting/reinstalling, defeating the per-machine daily quota even with the
0.7.3 per-IP layer in place. Free cloud edits are now tracked against a GitHub account,
verified server-side against GitHub's own API (`/api/auth-github`) and bound to a signed
session token the client can't forge. The per-IP layer remains as a second check. Rollout
is gradual: `REQUIRE_AUTH` stays off until most installs are updated, then flips on to
fully close the legacy path.
* **Fixed: Pro subscribers were still hitting the free-tier daily quota** — `/api/chat` and
`/api/fallback` never actually checked license status server-side, so Pro users on the
default cloud backend were capped at 20/day same as free users. Both endpoints now accept
a `licenseKey` and skip all quota checks entirely for an active Pro or Enterprise license.

### Added

* **Enterprise plan** — a new self-serve Stripe plan, detected automatically from the
purchased Price ID via the webhook and tagged as `plan: 'enterprise'`. Functionally
identical to Pro (fully unmetered) — the difference is price and support tier.
* **Team plan** — flat $25/month for up to 5 seats, aimed at small dev teams. One
subscription = one team; the owner allocates seats from inside the extension
(`Freebird: Manage Team Seats` — list/add/remove) via the new `/api/team-seats`
endpoint, no separate dashboard. Cancelling the owner's subscription cancels all
seats. Seats are fully unmetered, same as Pro/Enterprise.
* **First-run walkthrough** — new installs now see a guided walkthrough (backend choice →
GitHub sign-in → first edit → command reference → optional upgrade) instead of landing on
an empty chat panel with no orientation.
* Status bar and chat header now show **Team** / **Enterprise** vs **Pro** distinctly, and
reflect a signed-in GitHub account when on the free tier.

## \[0.7.4] — 2026-06-28

### Changed

* **README** — added a GitHub star call-to-action to help with discovery.

## \[0.7.3] — 2026-06-28

### Fixed

* **Second quota-bypass layer (per-IP)** — the daily quota now enforces two layers: the
per-machine cap (20/day) and a higher per-IP cap (200/day). Resetting the machine ID still
counts against the IP, closing the bypass. The IP limit is set high (200) so shared networks
(offices, VPNs, university campuses) aren't blocked.
* **Fallback endpoint no longer bypasses quota** — `/api/fallback` previously had no daily
quota, so it could be used to sidestep `/api/chat`. It now enforces the same per-machine and
per-IP daily caps, sharing the same Redis keys. As a result, cloud fallback (when Ollama is
unreachable) now counts toward the daily free-edit quota.

## \[0.7.2] — 2026-06-28

### Added

* **Conversion funnel telemetry** — tracks the full path from `quota_wall_shown` →
`upgrade_clicked` → `pro_subscribed` (recorded server-side from the Stripe webhook). The
analytics dashboard now shows a Conversion Funnel section with wall→click→paid rates, plus
unique-machine and new-subscription KPIs, so conversion can be diagnosed with data.

### Security

* **Resolved all dependency vulnerabilities** — upgraded the `@vscode/vsce` build tool
(2.32.0 → 3.9.2) and patched its transitive deps (`undici`, `form-data`, `markdown-it`).
These were dev/build-time only and never shipped to users; `npm audit` is now clean.

## \[0.7.1] — 2026-06-28

### Changed

* **Pro is now the primary CTA on the power-user quota wall** — engaged users who hit the
daily limit are led with "Upgrade to Pro — $6/month" instead of a free 30-day trial. The
trial is demoted to a quiet inline link, and the wall now emphasizes Pro value (unlimited
edits, BYOK, project memory) rather than free escape hatches.

## \[0.7.0] — 2026-06-28

### Added

* **Machine ID in telemetry** — telemetry now reports a stable per-machine ID, and the
backend tracks `_unique_machines` per day for accurate unique-user analytics (relaunches no
longer inflate the count).

### Fixed

* **Quota reset bypass** — the daily free-edit quota was keyed on a per-launch session ID, so
quitting and reopening VS Code reset the quota. Quota is now keyed on a stable machine ID
that persists across restarts, closing the bypass. Users who need more than the daily free
edits are pointed to Pro ($6/mo).

## \[0.6.13] — 2026-06-26

### Fixed

* **Broken README images** — restored correct file paths for the two "See It in Action"
screenshots. Updated version badge to match current release.

## \[0.6.12] — 2026-06-26

### Changed

* **README rewrite for SEO & traffic** — competitive comparison table (vs Copilot, Cursor),
keyword-rich subtitle and meta line, new "What Freebird Replaces" section, updated free tier
from 5 → 20 edits/day throughout, tighter copy and formatting across all sections. Removed
the model customization section to reduce noise.

## \[0.6.11] — 2026-06-26

### Added

* **Suggested prompts on welcome screen** — four clickable prompt buttons (explain file,
find bugs, refactor, write tests) to help new users get started immediately.
* **Usage stats bar** — shows edits used today, remaining quota, and sessions on the
welcome screen. Remaining count highlights amber when 3 or fewer edits are left.

## \[0.6.10] — 2026-06-25

### Added

* **Personalized quota wall for power users** — users with 15+ edits in a session see a
founder message from Adisa offering a free 30-day Pro trial via email, instead of the
generic upgrade wall. Regular users still see the standard quota wall.
* **Announcement endpoint** — new `/api/announcement` serverless function for dynamic
founder messages. Currently inactive; flip the commented config to broadcast to all users.

## \[0.6.9] — 2026-06-23

### Added

* **Backend health endpoint** — new `/api/health` serverless function pings Gemini with a
minimal request and returns `200 ok`, `502 degraded`, or `503 down`. Wire it up to
UptimeRobot (or any monitor) at `https://freebird-backend.vercel.app/api/health` to get
alerted when the Gemini integration goes down.

## \[0.6.2] — 2026-06-23

### Fixed

* **Critical: api\_error on first message** - users on the default Ollama backend were hitting
connection errors immediately because Ollama auto-install was silently failing on most machines
(blocked by macOS Gatekeeper, Windows UAC, and corporate firewalls). This has been replaced
with a clear, actionable prompt.
* **Upgrade button not reaching Stripe** - pricing mismatch between in-extension messaging
($6 USD) and Stripe checkout (A$9) caused users to abandon at checkout. Stripe is now
correctly set to $6 USD/month.

### Added

* **Gemini Flash as default free tier** - new installs now work immediately with no setup.
Gemini 2.0 Flash powers your 5 free advanced edits/day via the Freebird cloud backend.
No Ollama installation required to get started.
* **Automatic Ollama → Gemini fallback** — if you have Ollama configured but it becomes
unreachable, Freebird now automatically falls back to Gemini Flash instead of showing
an error. A one-time notification explains what happened.
* **Post-quota Gemini fallback** — after your 5 free cloud edits are used, Freebird tries
local Ollama first (if installed), then falls back to Gemini Flash (20 fallback
requests/hr) so you're never completely blocked.
* **Upgrade prompt telemetry** — tracks when users see and interact with the upgrade prompt,
giving better visibility into the conversion funnel.

### Changed

* **Default backend changed from `ollama` to `cloud`** — new installs default to Gemini Flash.
Existing users with a saved backend preference are unaffected.
* **Pricing updated to $6 USD/month** — replaces the previous A$9/month Stripe link.
Existing Pro subscribers are unaffected.
* **Ollama setup flow simplified** — instead of a silent auto-install that failed on most
machines, Freebird now shows a clear prompt with two options: install Ollama manually,
or switch to Gemini Flash cloud edits.
* **`/help` text updated** to reflect Gemini Flash as the free tier provider.

\---

## \[0.6.1] — 2026-06-19

### Added

* **Remote telemetry** — anonymous usage analytics sent to Vercel backend (event counts, no code/PII). Batched every 60 seconds, respects `freebird.telemetry.enabled` setting
* **Analytics dashboard** — password-protected dashboard at `/dashboard` showing sessions, feature popularity, backend/platform/version breakdowns, daily trends, and error tracking
* **Granular event tracking** — per-tool usage (`tool\_used\_read\_file`, `tool\_used\_edit\_file`, etc.), API errors, Ollama connectivity errors, tool execution errors

## \[0.6.0] — 2026-06-19

### Added

* **Download file tool** — agent can download files from URLs and save them to the workspace
* **Create diagram tool** — agent can generate Mermaid diagrams (flowcharts, sequence, ER, Gantt, etc.) and render them in a live preview tab
* **Copy file tool** — agent can copy/paste files within the workspace
* **Thinking animation** — fun rotating status phrases while AI is processing ("Herding electrons...", "Pondering...", "Discombobulating...", etc.)
* **Auto Ollama setup** — on first load, automatically detects, starts, or downloads+installs Ollama without prompting (cancellable progress notification)
* **Upgrade nudges** — contextual, dismissible Pro upgrade prompts for free users: when cloud edits run low, after impressive multi-tool agent runs, and periodically in Ollama fallback mode

### Changed

* **DeepSeek default model** updated from `deepseek-coder-v2` to `deepseek-reasoner` (V4-pro)
* DeepSeek backend label updated to "DeepSeek V4-pro" in the configure picker
* Model override description updated with `deepseek-reasoner` as default

## \[0.4.3] — 2026-06-14

### Added

* **Live HTML preview** — the agent can open a rendered preview tab for any HTML file it creates or edits (`preview\_html`), no Live Server extension required. Preview auto-refreshes on save. Also available via right-click → "Freebird: Preview HTML" on any HTML file.
* **Free trial for the agent** — free users get 5 full codebase-aware agent runs per month (indexing, multi-file edits, inline edit) before falling back to plain chat. Remaining count shown via `/help` and after each trial run.

### Improved

* `edit\_file` now falls back to a whitespace-insensitive line match when an exact `oldStr` match isn't found, making edits more reliable
* When building a website, the agent now writes every file the HTML references (CSS, JS, etc.) instead of leaving dangling `<link>`/`<script>` references

### Changed

* README refresh: marketplace badges, clearer "affordable open-source Copilot alternative" positioning, optimized keyword list for search discovery, and new SVG hero banner + feature-highlight graphics (`media/banner.svg`, `media/feature-grid.svg`)

## \[0.4.2] — 2026-06-13

### Improved

* Agent now outlines a short plan (numbered steps) before tackling multi-step or multi-file tasks, so you can see what it's about to do — similar to Cursor Composer

### Changed

* Extension icon recolored to a monochrome grey/black-and-white palette for a more professional look
* Removed decorative emoji from README section headers

## \[0.4.1] — 2026-06-13

### Docs

* Note in the `freebird.model` setting and README recommending `claude-sonnet-4-6` for heavier multi-file agent tasks (Pro)

## \[0.4.0] — 2026-06-13

### Added

* **Project memory (Pro)** — Freebird can save notes (conventions, decisions, in-progress work) to `.freebird/memory.md`, which is automatically loaded into context on future requests. New `/memory` and `/forget` chat commands to view or clear it.

### Improved

* Agent now prefers actually creating files (`write\_file`) when asked to "make", "build", "create", or "scaffold" something, instead of just printing example code in chat

## \[0.3.1] — 2026-06-13

### Added

* Support contact (`support@ten-labs.com.au`) — shown in `/help`, the Stripe success/error pages, and the README

### Fixed

* License validation regex now matches the `FB-XXXX-XXXX-XXXX-XXXX` key format (previously still checked for the old `OP-` prefix, causing valid Pro keys to be rejected)

## \[0.3.0] — 2026-06-12

### Added

* **Tab autocomplete** — free inline ghost-text code completions, powered by Ollama, Claude, or OpenAI
* **Ollama onboarding** — on first run, prompts to install Ollama or pick a different AI backend if it isn't running

### Fixed

* Agent tool-calling loop (`executeToolCall` was missing) — codebase read/write/search/run-command/git actions now work, with approval gating and path-traversal protection
* Removed duplicate extension name shown in the chat webview header

### Security

* Backend: restrict CORS to known origins, validate license key format, strengthen Stripe webhook handling

## \[0.2.1] — 2026-06-12

### Changed

* **Renamed to Freebird AI** — new name, same product, zero conflicts
* All commands, settings, and extension IDs updated to `freebird.\*`
* License key format updated to `FB-XXXX-XXXX-XXXX-XXXX`

\---

## \[0.2.0] — 2026-06-12

### Added

* **@ file mentions** — type `@filename` in chat to inject any file as context
* **`/` command picker** — type `/` to see all slash commands with descriptions
* **Clear conversation** button + `/clear` command
* **`/help`** command listing all available commands and shortcuts
* **History trimming** — conversation capped to prevent context overflow
* **Pro gating** — Pro features now properly require an active license

### Improved

* **Chat UI redesign** — custom SVG logo, feature grid welcome screen, full markdown renderer
* **Markdown rendering** — headings, lists, blockquotes, code copy buttons
* **Performance** — workspace file tree cached per session (no re-scan on every message)
* **Performance** — license status cached in memory (no network call on every message)
* **Performance** — both caches pre-warmed at startup so first message is instant
* **Inline edit** — now sends surrounding context so the AI understands scope

### Fixed

* Pro features could be triggered without a valid license
* Offline grace period now only applies to previously server-confirmed keys

\---

## \[0.1.3] — 2026-06-09

### Added

* Initial marketplace release
* Standalone chat panel — no GitHub Copilot required
* Agentic codebase tools: read, search, write, edit files
* Multi-step agent loop with approve/reject flow
* Inline code editing with `Ctrl+Alt+K`
* AI commit message generation
* Git push and status support
* Ollama, Anthropic Claude, and OpenAI backends

