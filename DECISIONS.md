# Decisions

One page. The long form, with mechanics and measurements, is in [docs/DESIGN-NOTES.md](docs/DESIGN-NOTES.md).

## Trade-offs

- **State lives outside the container.** Each chat gets its own Docker volumes for `/workspace` and `/home/node` (where the agent keeps its session). OpenSandbox can't restart an *exited* container, so a dead sandbox is replaced automatically, once, and the replacement mounts the same volumes: files, the agent's memory and the app all come back. The replacement runs the agent's `start-server.sh`, so the preview returns within about 2 s. Failing that, the chat shows an error with a Restart button; there are no restart loops. Volumes sit behind a `ChatStorage` interface so object storage can replace them.
- **Pre-installed harness bridges.** Without them, each new chat's first answer waited 85–103 s for a `pnpm install` inside the sandbox; now it's 3 s. The image takes the bridge files from the pinned packages, so an upgrade can only make it slow, never break it.
- **The answer is saved at every step, and streamed through Redis.** A refreshed page replays the stream and keeps following it. A backend crash loses at most the step in progress. On restart, interrupted turns are closed and their cut-off tool calls marked; the turn left behind in the sandbox stops after 60 s. *Limit:* this cleanup assumes a single API instance.
- **Agent questions are host-answered tool calls.** The turn pauses with the question saved and the agent session parked. The answer continues the same turn in the same message, even after a refresh or a backend restart.
- **Harness and model are fixed after the first message,** because an agent's session belongs to its harness. The composer pickers change them before that.
- **OpenRouter goes through OpenCode's own provider,** because the adapter only forwards keys for providers it knows. Each sandbox receives only the key its model needs. "Latest" models were checked on openrouter.ai on 2026-11-28; adding a model is one line in the catalog.
- **The preview loads the sandbox's published port directly.** There's no proxy, so asset paths and hot reload just work. *Limit:* it only works on the machine running Docker.
- **Files tab reads on demand.** It refreshes when a turn ends, not live. Binary and large files are described rather than shown, and paths can't leave `/workspace`.
- **Attachments are saved into the sandbox, and images also go to the model.** The harnesses accept only images inline. Files are stored as data URLs in Postgres, with a 10 MB limit per file.
- **Loopback only.** There's no login, so the API, the infra and the sandbox ports all bind to `127.0.0.1`.
- **Smaller calls:** ESM NestJS (the AI SDK packages are ESM-only); TypeScript 6 (what Nest's CLI supports); Drizzle with migrations on startup; the open chat kept in the URL hash; sandboxes run as the unprivileged `node` user with 2 CPUs and 4 GiB.

## What I cut

- **Login.** It's a single-user local tool. *Risk:* anyone who can reach the API can run code in sandboxes; binding to loopback is the mitigation.
- **Keeping keys out of the sandbox.** The Anthropic or OpenRouter key is passed to each sandbox at runtime (never baked into the image). This is the first stretch goal.
- **Broad unit tests and UI tests.** 22 integration tests cover persistence and every turn-loop edge case: real HTTP, Postgres and Redis, with a scripted fake agent, so they need no model calls and run in 8 s. The UI is checked by hand against the list in `docs/PLAN.md`.
- **Deleting a chat's volumes.** OpenSandbox has no API for it; `pnpm clean:volumes` removes the leftovers.

## With another week

1. **Keys never enter the sandbox.** The harness can broker credentials if the sandbox session supports request transformations; it logs "Falling back to less secure credential forwarding" today. I'd implement that in the OpenSandbox adapter, behind an egress proxy that denies by default.
2. **Tokens and cost in the UI.** Usage already arrives on each answer (`pnpm measure` reads it). I'd store it on the message and show a per-answer breakdown and a running chat total from our own price table.
3. **More agents,** for example Codex or Pi, and switching harness mid-project while keeping the files.
4. **Several API instances.** Move turn ownership and interrupted-turn cleanup from memory into Redis.
5. **Idle stop and resume** through `ChatStorage` with object storage, and real volume deletion through the Docker API.
6. **Playwright tests** for the must-have checklist, and a preview proxy so it works when deployed remotely.
