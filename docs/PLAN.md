# Plan — Agent Workspace take-home

Source: `Agent-Workspace-Take-Home.pdf` (not committed). Budget: 7 days, ~25–35 focused hours.

Package versions checked on 2026-11-28 (they will be pinned exactly):
`ai@7.0.184`, `@ai-sdk/harness@1.0.196`, `@ai-sdk/harness-claude-code@1.0.200`,
`@ai-sdk/harness-opencode@1.0.199`, `@ai-sdk/react@4.0.189`, `@alibaba-group/opensandbox@1.2.1`.
Local toolchain: Node 24.22, pnpm 12.4, Docker 29, Compose 2.40.

---

## 1. Classification of every point in the brief

### A. Action plan — things only you (Ahmed) do

| # | Action | When |
|---|--------|------|
| A1 | Put `ANTHROPIC_API_KEY` and `OPENROUTER_API_KEY` in `.env` (never commit it) | Before phase 2 |
| A2 | Review each commit (small on purpose). You must be able to explain every line in the follow-up call | Continuously |
| A3 | Test the must-haves by hand against the checklist in §3 and give feedback **before** any stretch goal starts | End of phase 4 |
| A4 | Run the clean-machine test: fresh clone → follow README → working in < 10 min | Phase 5 |
| A5 | Run `pnpm measure` and check the numbers in `docs/NUMBERS.md` (TTFT, sandbox start, cost per turn) | Phase 5 |
| A6 | Record the 5-minute video: demo first, then a walkthrough of the most interesting code (sandbox adapter, turn loop, resume) | Last day |
| A7 | Review and personalise the drafted `README.md`, `DECISIONS.md`, `docs/AI-USAGE.md` (I draft them as you; they must be honest) | Last day |
| A8 | Push the repo and send it, with video link | Day 7 |
| A9 | Prepare for the 60-min call: demo, defend 1–2 decisions, be ready for a small live change | After submit |

### B. Guidelines — rules every commit follows

Stack (required, so they "compare like with like"):
- Frontend: React + TypeScript (Vite), shadcn/ui, AI Elements, `@ai-sdk/react` `useChat`. Use AI Elements, then make them ours.
- Backend: NestJS. It owns chats, sandboxes and the agent turn loop.
- Agents: AI SDK v7 (`ai`) + `@ai-sdk/harness`, at least `harness-claude-code` + one other (we use `harness-opencode`).
- Sandboxes: OpenSandbox (`@alibaba-group/opensandbox`), Docker runtime, local. We implement the harness sandbox interface on top of it.
- PostgreSQL for chats, messages, sandbox state. Redis for resumable streams.
- `docker compose` for infra + **one documented command** to run everything. Must run on a clean machine.

Ground rules:
- No Vercel Sandbox, E2B or other hosted sandboxes.
- Never commit an API key; `.env` is ignored, `.env.example` is shipped. No key baked into any image.
- Pin every dependency version exactly (`save-exact`, lockfile committed).
- Small commits, one per feature, readable history. No giant final commit.
- Read and use the AI SDK / harness / OpenSandbox docs as intended (no hand-rolled replacements for what the SDK gives).
- Minimal, clear code; I must be able to explain all of it.
- Handle edge cases: stop mid-tool-call, refresh during a question, sandbox that dies, backend restart mid-turn.
- Back every claim with a measurement; write honest notes on what doesn't work.
- Product decision unclear → pick one, write it in `DECISIONS.md`, move on.
- Wireframes are a guide, not a spec.
- Stretch goals only on top of a solid baseline (red flag otherwise).

Scoring to keep in mind: must-haves 30%, architecture/code 25%, stretch depth 20%, UX polish 15%, docs/numbers/decisions 10%.

### C. Features to commit

Must-haves (all of them, in phases 1–4):
- **Chats**: sidebar create / open / rename / delete · stored in Postgres, reload or backend restart loses nothing · pick harness + model per chat.
- **Agent turns**: stream text, reasoning, tool calls with AI Elements (collapsible tools) · Stop ends the turn cleanly and keeps the partial answer · refresh mid-answer resumes the stream (Redis) · agent question shown inline, answering continues the turn.
- **Sandboxes**: one OpenSandbox sandbox per chat implementing the harness sandbox interface · follow-ups continue the same agent session · status visible (starting / ready / error).
- **Workspace panel**: file tree + read-only file viewer · live preview of the dev server (:8080) · attach an image or file to a message.

Stretch goals — **not started until you sign off the baseline** (your picks):
- 🔐 Keys never enter the sandbox (credential broker outside container, egress deny-by-default).
- 🔀 More agents and models (3+ harnesses, switch harness mid-project keeping files).
- 💸 Tokens and cost (per-message breakdown, own price table, running chat total).
- Not planned: fast first reply, idle stop/resume, "worked for", ops view, cloud-ready.

Hand-in deliverables: Git repo · README (setup < 10 min, architecture sketch, done list) · DECISIONS.md (one page) · 5-min video · numbers (TTFT, sandbox start, cost per turn + method) · AI-usage note.

---

## 2. Commit plan

Layout: pnpm workspace — `apps/api` (NestJS), `apps/web` (Vite React), `docker/` (sandbox image), `docker-compose.yml`.
Each line below is one commit. ★ = you test it before I continue.

### Phase 0 — foundation
1. `chore: pnpm workspace, pinned versions, .env.example, root scripts`
2. `chore(infra): docker compose for postgres, redis, opensandbox server`
3. `feat(api): NestJS app with validated env config and /health`
4. `feat(api): database schema and migrations for chats, messages, sandboxes`
5. `feat(api): chats REST API (create, list, get, rename, delete)`
6. `feat(web): Vite + shadcn + AI Elements shell with three-pane layout`
7. `feat(web): chat sidebar (create, open, rename, delete)` ★

### Phase 1 — sandbox
8. `feat(sandbox): sandbox runtime image (node 24, agent CLIs, no secrets)`
9. `feat(sandbox): OpenSandbox implementation of the harness sandbox interface`
10. `feat(sandbox): one sandbox per chat, status persisted and shown (starting/ready/error), reattach after restart` ★
    Also binds the API and the sandbox ports (OpenSandbox `publish_host`) to `127.0.0.1`, since there is no login (see DECISIONS.md).

### Phase 2 — Claude Code, one model (claude-sonnet-5-5)
11. `feat(agent): turn loop with Claude Code harness, streams UI messages, persists them`
12. `feat(web): useChat with AI Elements message, reasoning and collapsible tool parts` ★
13. `feat(agent): follow-ups resume the same harness session`
14. `feat(stream): resumable streams in Redis, refresh resumes mid-answer`
15. `feat(agent): stop ends the turn cleanly and keeps the partial answer`
16. `feat(agent): agent questions rendered inline, answer continues the turn` ★

### Phase 3 — workspace panel
17. `feat(workspace): file tree and read-only file viewer`
18. `feat(workspace): live preview of the sandbox dev server on :8080`
19. `feat(chat): attach images and files to a message` ★

### Phase 4 — models and providers (shows the cost of "new model" vs "new provider")
20. `feat(agent): model picker, add Claude Code models (opus-5-5, haiku-5-5)` — expected diff: model list + picker only
21. `feat(agent): OpenCode harness with one model` — expected diff: new adapter registration + image deps
22. `feat(agent): OpenCode models via OpenRouter` — expected diff: provider config + key + model list
23. `fix: edge cases (sandbox dies, backend restart mid-turn, refresh during question, stop mid-tool)` ★
    Includes restarting the dev server in a new sandbox: the agent keeps a start script (`start-server.sh`) in the workspace; after every sandbox create, `ChatStorage.restore()` runs it detached as `node` (idempotent: skipped if :8080 is in use; with a timeout; never blocks "ready"). A "Start dev server" button in the Preview tab runs the same script after a crash.

### Phase 5 — proof and docs
24. `test: integration tests for chats, turn loop, stop and resume`
25. `feat(scripts): pnpm measure — TTFT, sandbox start, cost per turn → docs/NUMBERS.md`
26. `docs: README, architecture sketch, DECISIONS.md, AI-USAGE.md`

→ **Stop. You test the full must-have checklist (§3) and give feedback.**

### Phase 6 — stretch goals (planned 2026-11-28)
Each goal is a small commit series, measured and documented, with a ★ at its end. Order: keys → agents → cost.

#### 🔐 Keys never enter the sandbox
Target from the brief: `env` or `cat` on any file in the sandbox shows no real key; outbound traffic denied by default.
How: the harness already supports credential brokering. If the sandbox session implements `addRequestTransformations`, the harness puts only a placeholder key (`aisdkhc_…`) in the sandbox and hands over rules (host + placeholder header → real header). OpenSandbox 1.2.1 has the matching parts: a **Credential Vault** in its egress sidecar (outside the sandbox container, with a TLS-intercepting proxy) and **network policies** (`defaultAction: deny` + allow rules).

27. `feat(sandbox): outbound traffic denied by default, with an allowlist` — `networkPolicy` at create: model APIs, npm, PyPI (and GitHub for git), set in one place; the credential proxy is switched on. Check: `curl example.com` fails, `pnpm install` and `pip install` work.
28. `feat(sandbox): credentials brokered outside the sandbox (Credential Vault)` — `OpenSandboxSession.addRequestTransformations` turns the harness's rules into vault credentials and bindings; Claude Code and OpenCode (Anthropic) get placeholders only. Check: a turn still works; `env` and a grep of the whole filesystem find no key.
29. `feat(agent): the OpenRouter key is brokered too` — OpenCode gets a placeholder in its config, and we add our own vault binding for `openrouter.ai` (the adapter has none).
30. `test: no real key reachable in the sandbox; measure the proxy's overhead` ★ — an integration test against the real OpenSandbox (no model call): start a brokered sandbox, run `env` and `grep -r` for the key. `pnpm measure` before/after for TTFT. DECISIONS/NUMBERS updated; existing chats get a new sandbox once (files kept on volumes).
Risk: the sandbox must trust the proxy's CA (e.g. `NODE_EXTRA_CA_CERTS`); if OpenSandbox doesn't provide it, I set it up in the image. If the vault can't do what the harness needs, fallback: point each CLI's base URL at a small broker in the API (no TLS interception) and allow only that in egress.

#### 🔀 More agents and models
Target: three or more harnesses with several models each; switch harness mid-project without losing the workspace files.

31. `feat(agent): Pi harness, with Claude models` — `@ai-sdk/harness-pi`. Pi runs its agent loop in the API process and uses the sandbox only for files and shell, so its key never enters the sandbox by design and there is no bridge to pre-install. Models: Sonnet 5.5, Opus 5.5, Haiku 5.5.
32. `feat(agent): more models per harness` — OpenCode: add Opus 5.5 and Haiku 5.5 next to the OpenRouter models; Pi: OpenRouter models via its custom-provider setting, if that works (verified with one cheap turn; otherwise documented as not supported).
33. `feat(chat): switch agent or model mid-project, files kept` ★ — the pickers stay enabled after the first message. A switch starts a new agent session in the same sandbox (same volumes, so all files stay) and gives the new agent a short transcript of the conversation so far. The chat shows a divider ("Switched to OpenCode · DeepSeek V4.1 Flash"). DECISIONS updated (this replaces "fixed after the first message").

#### 💸 Tokens and cost
Target: per message, input / cache read / cache write / output tokens behind one icon with a breakdown on hover; the price computed from our own per-model table; a running total for the chat; the number matches Anthropic's price list.

34. `feat(agent): token usage saved on every answer, per model` — usage stored with the message (new `metadata` column), **one entry per model** that worked on the reply (Claude Code can call a second, smaller model inside one reply; the wireframe shows sonnet-5-5 and haiku-5-5 rows), plus the context used by the last call. Price table, with each model's context window, moves to `apps/api/src/agents/prices.ts`, shared with `pnpm measure`.
35. `feat(web): usage per answer on hover, running total per chat` — follows the brief's wireframe: under each answer, `◎ 48.2k tokens · $0.084`; hovering opens **"Usage for this reply"**: a table MODEL · IN · CACHE R/W · OUT · $ with one row per model and compact numbers (`3.1k`, `38k / 4.2k`, `0.079`), then **"Context used 41k / 200k"** with a progress bar. The chat's running total sits in the header. Built on AI Elements where it fits.
36. `test: costs match the price list` ★ — tests with known token counts against Anthropic's published prices (and OpenRouter's), including cache reads/writes; one real turn cross-checked in NUMBERS.md. Docs updated.

Not planned: Codex (documented for OpenAI keys only; there's no OpenAI key here), fast first reply, idle stop, "worked for", ops view, cloud-ready.

---

## 3. Must-have acceptance checklist (for A3)

- [ ] Create, open, rename, delete chats from the sidebar
- [ ] Reload page: chats + messages intact. `docker compose restart` / kill API: still intact
- [ ] New chat: pick harness + model; the choice is shown on the chat
- [ ] Text, reasoning and tool calls stream; tool calls collapse
- [ ] Stop mid-text and mid-tool-call: turn ends, partial answer stays after reload
- [ ] Refresh mid-answer: stream continues where it was
- [ ] Agent asks a question: shown inline; answering continues; refresh while question open still shows it
- [ ] Each chat has its own sandbox; status starting → ready; kill the container → error shown, next message recovers
- [ ] Follow-up "what did I just ask you?" answers correctly
- [ ] File tree shows files the agent wrote; viewer is read-only
- [ ] Preview shows the app on :8080 and updates live
- [ ] Attach an image and a text file; the agent can see both
- [ ] Works for Claude Code and OpenCode

## 4. Working decisions (go to DECISIONS.md)

- Harness and model are chosen at chat creation and locked after the first message (a harness session can't move between agents; switching mid-project is a stretch goal).
- Baseline passes the API key to the sandbox as a runtime env var (never in the image). Removing it is the "keys never enter the sandbox" stretch.
- Sandbox starts when a chat is opened, not on chat creation (no cost for empty chats) and not on the first message (startup hidden behind typing).
- Test runner: Vitest. PDF brief is git-ignored.
- ORM: Drizzle (thin, typed, SQL-like).
- OpenCode's first model uses the Anthropic key (commit 21). OpenRouter comes in commit 22 with OpenAI GPT, Google Gemini and DeepSeek (latest coding models, exact IDs checked against OpenRouter at that commit).
- Pace: stop at every ★ for review. Commits carry a `Co-Authored-By: Claude` trailer.
