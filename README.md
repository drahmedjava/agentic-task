# Agent Workspace

A chat UI for real coding agents. Each chat gets its own sandbox (an OpenSandbox container) where an agent (Claude Code, OpenCode or Pi) builds an app. You watch it work: text, reasoning and tool calls stream in, and the app's dev server shows live next to the chat.

Stack: React + Vite + shadcn/ui + AI Elements + `useChat` · NestJS · AI SDK v7 + `@ai-sdk/harness` (Claude Code, OpenCode, Pi) · OpenSandbox (Docker runtime) · Postgres · Redis.

## Setup (under 10 minutes)

Tested on Linux (Ubuntu). Nothing gets installed on your machine for you; you need:

| Prerequisite | How to get it |
|---|---|
| **Docker Engine** with the **Compose v2** plugin | [Install Docker Engine](https://docs.docker.com/engine/install/) (Compose comes with it), then let your user run it without sudo: `sudo usermod -aG docker $USER` and log in again |
| **Node 24** | [nodejs.org](https://nodejs.org/en/download), or `nvm install 24`, `nvm alias default 24`, `nvm use default` |
| **pnpm 12** | `corepack enable` (corepack ships with Node 24 and provides the exact version `package.json` pins) |
| An **Anthropic API key** | [console.anthropic.com](https://console.anthropic.com/). An **OpenRouter key** is optional and adds GPT, Gemini and DeepSeek. |
| About 5 GB free disk, and ports 3000, 5173, 5432, 6379 and 8090 free | |

```sh
git clone <this repo> agent-workspace && cd agent-workspace
cp .env.example .env        # then put your key(s) in .env
sh scripts/check-setup.sh   # checks all of the above; says how to fix what's missing
pnpm install
pnpm start
```

Open http://localhost:5173.

`pnpm start` runs four steps:
1. checks the setup again (`scripts/check-setup.sh`) and stops with the fix if something is missing;
2. starts Postgres, Redis and the OpenSandbox server (`docker compose up -d --wait`);
3. gets the images every sandbox needs, so the first chat doesn't wait for downloads: OpenSandbox's execd and egress images (versions from `infra/opensandbox.toml`) are pulled if missing, and the sandbox image `drahmedjava/agent-workspace-sandbox:3` is used from a local copy, otherwise pulled from Docker Hub, otherwise built;
4. runs the API on :3000 and the web app on :5173 (`pnpm dev`).

Pulling the images (about 430 MB compressed for the sandbox image) is the slow part of a first start. The published image is x86-64; on another architecture, such as an ARM Mac, the pull fails and the image is built locally instead, which takes about 6 minutes. After the first start, `pnpm dev` alone is enough.

Everything binds to `127.0.0.1`: there is no login, so nothing is reachable from outside this machine. Keys stay in `.env` (git-ignored), are never baked into an image, and never enter a sandbox (see below). The OpenSandbox server runs on Docker's host network; this setup is tested on Linux.

| Command | What it does |
|---|---|
| `pnpm start` | Everything, as above |
| `sh scripts/check-setup.sh` | Checks the prerequisites, `.env` and free ports; installs nothing |
| `pnpm dev` | API + web (infra and image already up) |
| `pnpm sandbox:image` | Builds the sandbox image locally |
| `pnpm sandbox:push` | Builds it and pushes it to Docker Hub (`docker login` first). Bump the tag in `scripts/sandbox-image.sh` and `apps/api/src/config.ts` when the image changes. |
| `pnpm test` | 35 tests (needs the infra and internet access; no model calls) |
| `pnpm measure` | Real turns through the running app → [docs/NUMBERS.md](docs/NUMBERS.md) (costs a few cents) |
| `pnpm clean:volumes` | Removes Docker volumes left by deleted chats |

## Using it

1. **New chat**, then pick the agent (Claude Code, OpenCode or Pi) and model in the composer. You can switch later too: the files stay, and the new agent gets a summary of the chat.
2. Ask for an app, for example "build a counter app with Vite". The agent works in `/workspace` and starts the dev server on :8080. The **Preview** tab shows it live; **Files** shows what it wrote, read-only.
3. Attach images or files with the paperclip. **Stop** ends a turn and keeps what it did. If the agent asks a question, answer it inline.

## Architecture

![Architecture: browser, NestJS API, Postgres, Redis, OpenSandbox and one sandbox container per chat](docs/architecture.svg)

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
| Agent and model per chat | Claude Code (Sonnet, Opus, Haiku 5.5), OpenCode and Pi (both: Sonnet, Opus, Haiku 5.5, plus GPT-6.2 Sol, Gemini 4 Carbon and DeepSeek V4.1 Flash via OpenRouter). |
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

**Stretch goals** (planned in `docs/PLAN.md`, phase 6):

- 🔐 **Keys never enter the sandbox: done.** The sandbox only gets placeholder keys; OpenSandbox's Credential Vault, in an egress sidecar outside the container, swaps in the real ones as requests leave. Outbound traffic is denied except for model APIs, npm, PyPI and GitHub. The brief's target holds: the agent's own `env`, and a scan of every process and file in the sandbox, show no real key.
- 🔀 **More agents and models: done.** Three harnesses (Claude Code, OpenCode, Pi) with 3 to 6 models each. Switching agent or model mid-project keeps the sandbox and all its files; the new agent starts with a transcript of the chat (tested: OpenCode read the file Pi wrote and knew the chat's first request).
- 💸 **Tokens and cost: done.** Under each reply: `◎ 37k tokens · $0.005`; hovering shows "Usage for this reply" as in the brief's wireframe (per model: in, cache read/write, out, $; then the context used). The chat's running total is in the header. Prices come from our own table, checked against Anthropic's price list by unit tests.
- ⏱ **"Worked for 1m 12s": done.** Left of the tokens and cost under each reply, as in the wireframe. It counts up live while the agent works (a refresh keeps the right time, as it counts from the turn's start on the server). Stopped and failed turns keep the time worked; a reply continued after a question adds to it, and the wait for the answer doesn't count. Tested with the fake agent.

## Numbers

From [docs/NUMBERS.md](docs/NUMBERS.md) (`pnpm measure`, medians):

| | Sandbox start | First token, first turn | First token, follow-up | Cost per turn |
|---|---|---|---|---|
| Claude Code · Sonnet 5.5 | 5.4 s | 6.9 s | 3.5 s | ~$0.0045 with a warm cache (~$0.05 cold) |
| OpenCode · DeepSeek V4.1 Flash | 5.2 s | 5.8 s | 1.4 s | ~$0.0004 |

Sandbox start includes the egress sidecar and credential proxy that keep keys out of the sandbox; without them it was 0.6 s. How each number is measured is in that file.

## Known limitations

- **Single user, local only:** there's no login, and the preview URL only works on the machine running Docker.
- **Sandbox egress:** the egress sidecar's two upstream DNS servers stay reachable by IP. Code in a sandbox can *use* the brokered keys through the proxy (it can't read them).
- **One API instance:** cleanup after a restart assumes a single instance.
- **Turn in flight when the API dies:** the agent keeps working in the sandbox for up to 60 s. Its file changes land, but they aren't in the saved answer.
- **Deleted chats leave their volumes** until `pnpm clean:volumes`.
- **GPT models in OpenCode** use a tool the harness doesn't declare (`apply_patch`). It works, and the server logs an error for it.

## More

- [DECISIONS.md](DECISIONS.md): trade-offs, what I cut, what's next.
- [docs/DESIGN-NOTES.md](docs/DESIGN-NOTES.md): the long form, with measurements.
- [docs/NUMBERS.md](docs/NUMBERS.md): TTFT, sandbox start, cost per turn, and how they're measured.
- [docs/AI-USAGE.md](docs/AI-USAGE.md): how I used AI tools.
