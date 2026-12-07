# Decisions

Mechanics and measurements are in [docs/DESIGN-NOTES.md](docs/DESIGN-NOTES.md).

## Trade-offs

- **State lives outside the container.** Each chat has its own volumes for `/workspace` and `/home/node` (the agent's session). OpenSandbox can't restart an exited container, so a dead sandbox is replaced once, automatically, on the same volumes; the agent's `start-server.sh` brings the preview back in about 2 s. A second failure shows Restart, never a loop. After a restart, chats whose container is gone show "stopped" and start again when opened. Volumes sit behind a `ChatStorage` interface.
- **Pre-installed harness bridges.** A new chat's first answer drops from 85–103 s (a `pnpm install` in the sandbox) to 3 s. The files come from the pinned packages, so an upgrade can only make it slow, never break it.
- **Answers saved at every step, streamed through Redis.** A refresh replays and follows the stream; a crash loses at most the current step. On restart, interrupted turns are closed and cut-off tools marked; the orphaned turn stops after 60 s. *Limit:* single API instance.
- **Agent questions are host-answered tool calls.** The turn pauses with the question saved and the session parked; the answer continues the same message, even after a refresh or restart.
- **Three harnesses, switchable mid-project.** Claude Code, OpenCode and Pi, with Claude models plus GPT, Gemini and DeepSeek via OpenRouter (not in Claude Code). Pi runs its loop in the API process, so it needs no bridge and its key never nears the sandbox. Sessions can't move between harnesses, so a switch keeps the sandbox and starts a fresh session with a transcript of the chat (last 12k characters).
- **OpenRouter through OpenCode's own provider,** since the adapter only forwards keys it knows. Each agent session gets only the placeholder for the key its model needs.
- **Keys never enter the sandbox; egress is deny-by-default.** The sandbox holds placeholders. Our session hands the real keys to OpenSandbox's Credential Vault, in an egress sidecar outside the container, which swaps them in as requests leave and enforces an allowlist (model APIs, npm, PyPI, GitHub) on DNS and IP. Tested: the agent's `env` and a scan of every file and process find no key. *Cost:* sandbox start 0.6 s → ~5 s. *Gap:* the sidecar's two DNS servers stay reachable by IP.
- **Tokens and cost priced by us, per model.** Each model call is priced from `agents/prices.ts` and summed per model, with the context used; unit tests check it against the price list. The harnesses' own figures aren't used: Claude Code's is a session running total, OpenCode uses its own catalogue.
- **Time worked is measured on the server,** from the request to the turn's end, sandbox start included; the UI counts up from that start, so it survives a refresh. A paused question's wait isn't counted.
- **Preview loads the sandbox's published port directly.** No proxy, so assets and hot reload just work. *Limit:* only on the Docker machine.
- **Files tab reads on demand,** refreshing when a turn ends. **Attachments** go into the sandbox; images also go to the model (10 MB per file).
- **Smaller calls:** ESM NestJS (the AI SDK is ESM-only); Drizzle with migrations on startup; sandboxes run as unprivileged `node` with 2 CPUs and 4 GiB; everything binds to `127.0.0.1`.

## What I cut

- **Login.** A single-user local tool; loopback binding is the mitigation.
- **Broad unit and UI tests.** 35 tests cover persistence and every turn-loop edge case over real HTTP, Postgres and Redis with a scripted fake agent: no model calls, 8 s. The UI is checked by hand against `docs/PLAN.md`.
- **Deleting a chat's volumes.** OpenSandbox has no API for it; `pnpm clean:volumes` removes leftovers.

## With another week

1. **Several API instances:** turn ownership and restart cleanup move into Redis.
2. **Idle stop and resume** via `ChatStorage` on object storage; real volume deletion.
3. **Playwright tests** for the must-haves, and a preview proxy for remote deployment.
