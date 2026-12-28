# Freebird AI: AI coding assistant for VS Code

**No 5-hour blocks. Finish the feature while you're in it.**

37,000+ downloads on the VS Marketplace and Open VSX.

Locked out mid-task until a limit resets, or out of credits halfway through the month? Freebird Pro is a flat US$9.90 a month with no 5-hour window, no weekly cap and no token credits. Cloud chat and edits are unlimited, and when your monthly Claude Sonnet steps run out, Agent mode carries on with Claude Haiku at no extra charge.

**Build a project from an empty folder, or change the one you have.** Freebird creates the files, writes the code and runs commands, and you approve each step. Bigger projects are built in stages. Free to install. No API key needed: 10 free cloud edits a day and 3 free agent runs.

[![VS Marketplace](https://img.shields.io/visual-studio-marketplace/v/TenLabs.freebird-ai?style=flat-square&label=VS%20Marketplace&color=0066B8)](https://marketplace.visualstudio.com/items?itemName=TenLabs.freebird-ai)
[![License: MIT](https://img.shields.io/badge/license-MIT-green?style=flat-square)](https://github.com/Adilaw12/freebird-vscode/blob/main/LICENSE)
[![GitHub Stars](https://img.shields.io/github/stars/Adilaw12/freebird-vscode?style=flat-square&logo=github&label=stars&color=181717)](https://github.com/Adilaw12/freebird-vscode)

![Freebird asking for approval before writing a file, then restoring it from a checkpoint](media/freebird-demo.gif)

## Start in a minute

1. Install **Freebird AI** from the VS Code Marketplace or Open VSX
2. Open the chat with `Ctrl+Alt+O` (`Cmd+Alt+O` on Mac)
3. Type `/agent build a todo API in Python with tests` in an empty folder, or `/agent add an email validator to the signup form` in your own project

To edit in place, select code and press `Ctrl+Alt+K` (`Cmd+Alt+K` on Mac).

## You stay in control

- **Approve before anything changes.** Edits open as a diff, new files show a preview, commands are shown before they run.
- **Undo a whole agent turn.** Each turn that changes files gets a checkpoint with a Restore button. Shell commands and `git push` can't be undone, and Freebird says so.
- **Use your own model.** Ollama, Claude, OpenAI, DeepSeek, Qwen, Kimi or any OpenAI-compatible endpoint. Keys are kept in VS Code's secure storage.
- **Work fully offline.** With Ollama, chat and Agent mode run on your machine and no code leaves it.

## Audit your code

Run **Freebird: Use Prompt Template** and pick one:

- **Security Auditor** (free): findings with file and line, how each could fail, and a fix
- **Codebase Cartographer** (free): architecture, data flow and technical debt, with a diagram
- **Pentest Readiness Planner** (Pro or template subscription): prepares you for a penetration test. It does not replace one

## Work with your team

**Share Selection** (Pro): select code and get a read-only link. Your colleague needs no install or repo access, sees only that selection, and the link expires after 14 days. A Team plan covers up to 5 people.

## What you get

| | Free | Pro |
|---|:---:|:---:|
| Price | US$0 | US$9.90/month or US$99/year |
| Cloud chat, inline edit, AI commit | 10 a day | Unlimited |
| Agent mode (multi-file edits, terminal, checkpoints) | 3 runs (5 with your own key) | Included |
| Chat on Ollama or your own key | Unlimited | Unlimited |
| Search your codebase by meaning | | Included |
| Project memory, share a selection | | Included |
| Cloud model | Gemini Flash Lite | Claude Haiku, plus Claude Sonnet for a monthly allowance of agent steps |

**[Upgrade to Pro](https://freebird-backend.vercel.app/upgrade)** or start a **7-day trial, no card**, from the chat panel. Every payment has a [14-day refund, no reason needed](https://ten-labs.com.au/refunds).

- **Nigeria, Kenya and Egypt:** US$6/month or US$60/year, with 50 Sonnet agent steps a month.
- **Teams:** US$25/month for up to 5 seats. [Contact us](mailto:support@ten-labs.com.au).

## Also in the box

- `@file` context and `/` commands (`/commit`, `/push`, `/status`, `/help`)
- Project rules in `.freebird/rules.md`, loaded into every chat
- Web page reading for the agent, with private network addresses blocked (Pro)
- Related locations: after an agent edit, flags other places that may need the same change (Pro)
- Prompt templates: 3 free, 35 more with Pro or as a separate subscription. All unlocked for your first 7 days
- Tab completion: on by default with Ollama or your own key. On Freebird Cloud it is off by default while we make it faster (100 a day Free, 200 Pro)

![Architecture diagram Freebird produced from its own source code](media/Mermaid%20diagram_.jpeg)

## Privacy

| Backend | Where your code goes |
|---|---|
| Free cloud | Google (Gemini), under Freebird's account |
| Pro and trial cloud | Anthropic (Claude), under Freebird's account. Falls back to Gemini if Anthropic is unreachable |
| Cloud tab completion (off by default) | Google, or DeepInfra in North America, which states it does not store or train on it |
| Your own key | The provider you chose, under your account |
| Ollama | Nowhere. It stays on your machine |

Ten Labs does not store your code or conversations. The one exception is **Share Selection**: what you choose to share is kept for 14 days, then deleted. Anonymous usage analytics can be turned off with `freebird.telemetry.enabled`.

**Hong Kong and mainland China:** Google and Anthropic restrict access from there. Use DeepSeek, Qwen or Ollama.

**EU data residency:** the default cloud models run mostly on US infrastructure. Use Ollama, or set a Custom Provider pointing at `https://api.mistral.ai/v1`.

## Help and contributing

[support@ten-labs.com.au](mailto:support@ten-labs.com.au) · [Issues](https://github.com/Adilaw12/freebird-vscode/issues) · [Changelog](CHANGELOG.md)

MIT licence. Copyright © 2025 Ten Labs Pty. Limited
