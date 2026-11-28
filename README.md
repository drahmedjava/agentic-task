# Agent Workspace

A chat UI for real coding agents. Each chat gets its own sandbox (an OpenSandbox container) where an agent (Claude Code or OpenCode) builds an app. You watch it work: text, reasoning and tool calls stream in, and the app's dev server shows live next to the chat.

Stack: React + Vite + shadcn/ui + AI Elements + `useChat` · NestJS · AI SDK v7 + `@ai-sdk/harness` (Claude Code, OpenCode) · OpenSandbox (Docker runtime) · Postgres · Redis.

## Setup (under 10 minutes)

You need **Docker**, **Node 24** and **pnpm 12** (`corepack enable`), plus an **Anthropic API key**. An **OpenRouter key** is optional and adds GPT, Gemini and DeepSeek via OpenCode.

```sh
git clone <this repo> agent-workspace && cd agent-workspace
pnpm install
cp .env.example .env        # then put your key(s) in .env
pnpm start
```

Open http://localhost:5173.

`pnpm start` runs three steps:
1. starts Postgres, Redis and the OpenSandbox server (`docker compose up -d --wait`);
2. builds the sandbox image (`pnpm sandbox:image`);
3. runs the API on :3000 and the web app on :5173 (`pnpm dev`).

The first image build downloads the agent CLIs and takes about 6 minutes; later starts take seconds. After that, `pnpm dev` alone is enough.

Everything binds to `127.0.0.1`: there is no login, so nothing is reachable from outside this machine. Keys stay in `.env` (git-ignored) and are never baked into an image.

| Command | What it does |
|---|---|
| `pnpm start` | Everything, as above |
| `pnpm dev` | API + web (infra and image already up) |
| `pnpm test` | 22 integration tests (needs the infra; no model calls) |
| `pnpm measure` | Real turns through the running app → [docs/NUMBERS.md](docs/NUMBERS.md) (costs a few cents) |
| `pnpm clean:volumes` | Removes Docker volumes left by deleted chats |

## Using it

1. **New chat**, then pick the agent and model in the composer (fixed after the first message).
2. Ask for an app, for example "build a counter app with Vite". The agent works in `/workspace` and starts the dev server on :8080. The **Preview** tab shows it live; **Files** shows what it wrote, read-only.
3. Attach images or files with the paperclip. **Stop** ends a turn and keeps what it did. If the agent asks a question, answer it inline.

## Architecture

```
 Browser (React · AI Elements · useChat)
   │  REST: chats, files, preview      SSE: one turn's answer        GET /stream: resume after refresh
   ▼
 NestJS API ─────────────────────────────────────────────────────────────────────────────────────┐
   ChatsService ──► Postgres: chats, messages (UIMessage parts), sandboxes, agent_sessions (resume) │
   TurnsService ─ the turn loop:                                                                   │
     save user msg → SandboxService.ensure → AgentSessions.open (resume) → HarnessAgent.stream     │
     → toUIMessageStream → SSE to browser, teed into Redis (ResumableStreams)                       │
     → save after every step → on end: park the session (detach)                                   │
   SandboxService ─ one sandbox per chat; liveness check, replace once, restart dev server         │
   OpenSandboxSession ─ implements the harness sandbox interface (files, run/spawn, ports)          │
   ▼                                                                                              │
 OpenSandbox server (Docker runtime)                                                              │
   ▼                                                                                              │
 Sandbox container per chat (node user, 2 CPU / 4 GiB)                                            │
   /workspace and /home/node on per-chat Docker volumes (survive container replacement)          │
   harness bridge :4000 ◄── WebSocket from the API (via OpenSandbox's port proxy) ◄────────────────┘
   claude / opencode CLI ──► Anthropic / OpenRouter
   app dev server :8080 ◄── the Preview iframe loads it directly (port published on 127.0.0.1)
```

**One turn:**
1. The browser posts the new message.
2. The API saves it and makes sure the chat's sandbox is running, reattaching or replacing it.
3. It resumes the chat's agent session from Postgres and streams the harness output as AI SDK UI chunks.
4. The stream goes to the browser and, in parallel, to Redis, so a refreshed page can replay it.
5. The answer is saved after every step. At the end, the session is parked for the next turn.

Where to look:

| Path | What |
|---|---|
| `apps/api/src/sandbox/opensandbox-session.ts` | The harness sandbox interface on OpenSandbox |
| `apps/api/src/sandbox/sandbox.service.ts` | Sandbox per chat: start, reattach, replace |
| `apps/api/src/turns/turns.service.ts` | The turn loop: streaming, Stop, saves, recovery |
| `apps/api/src/turns/resumable-streams.ts` | Resume mid-answer (Redis) |
| `apps/api/src/agents/` | Catalog of agents and models, harness config |
| `apps/web/src/components/chat-view.tsx` | `useChat`, resume, questions, composer |
| `docker/sandbox/Dockerfile` | Sandbox image with the pre-installed harness bridges |

## What's done

**Must-haves: all done.**

| Must-have | Notes |
|---|---|
| Chats | Create, open, rename and delete from the sidebar. Stored in Postgres: a reload or backend restart loses nothing. |
| Agent and model per chat | Claude Code (Sonnet 5.5, Opus 5.5, Haiku 5.5) and OpenCode (Sonnet 5.5; GPT-6.2 Sol, Gemini 4 Carbon and DeepSeek V4.1 Flash via OpenRouter). |
| Streaming | Text, reasoning and collapsible tool calls, rendered with AI Elements. |
| Stop | Ends the turn cleanly, including mid-tool-call; the partial answer is kept. |
| Refresh mid-answer | The stream resumes from Redis. |
| Agent questions | Shown inline. Answering continues the same turn, even after a refresh or a backend restart. |
| Sandboxes | One OpenSandbox sandbox per chat, implementing the harness sandbox interface. Status is shown: starting, ready or error, with Restart. |
| Follow-ups | Continue the same agent session, across API restarts and sandbox replacement. |
| Files | File tree plus a read-only viewer with syntax highlighting. |
| Preview | Live preview of the dev server on :8080, with hot reload. |
| Attachments | Images and files: saved into the sandbox, and images also sent to the model. |

**Edge cases, each tested for real:**
- Stop mid-tool-call.
- A refresh during a question.
- A sandbox killed mid-turn: the turn ends cleanly, the sandbox is replaced and the app comes back.
- The backend killed mid-answer: the answer is kept up to its last step.
- Redis or Postgres restarting under the API.

**Stretch goals: none yet.** The plan is keys never entering the sandbox, then more agents and models, then tokens and cost. They come after the baseline is reviewed; see "With another week" in [DECISIONS.md](DECISIONS.md).

## Numbers

From [docs/NUMBERS.md](docs/NUMBERS.md) (`pnpm measure`, medians):

| | Sandbox start | First token, first turn | First token, follow-up | Cost per turn |
|---|---|---|---|---|
| Claude Code · Sonnet 5.5 | 0.6 s | 8.5 s | 10.1 s | ~$0.0045 with a warm cache (~$0.05 cold) |
| OpenCode · DeepSeek V4.1 Flash | 0.6 s | 10.7 s | 5.9 s | ~$0.0004 |

How each number is measured is in that file.

## Known limitations

- **Single user, local only:** there's no login, and the preview URL only works on the machine running Docker.
- **API keys enter the sandbox** as runtime environment variables. Removing them is the first stretch goal.
- **One API instance:** cleanup after a restart assumes a single instance.
- **Turn in flight when the API dies:** the agent keeps working in the sandbox for up to 60 s. Its file changes land, but they aren't in the saved answer.
- **Deleted chats leave their volumes** until `pnpm clean:volumes`.
- **GPT models in OpenCode** use a tool the harness doesn't declare (`apply_patch`). It works, and the server logs an error for it.

## More

- [DECISIONS.md](DECISIONS.md): trade-offs, what I cut, what's next.
- [docs/DESIGN-NOTES.md](docs/DESIGN-NOTES.md): the long form, with measurements.
- [docs/NUMBERS.md](docs/NUMBERS.md): TTFT, sandbox start, cost per turn, and how they're measured.
- [docs/AI-USAGE.md](docs/AI-USAGE.md): how I used AI tools.
- [docs/PLAN.md](docs/PLAN.md): the plan, commit by commit, and the must-have checklist.
