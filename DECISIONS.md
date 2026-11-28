# Decisions

Running log of trade-offs, kept to one page. Updated as the work goes on.

## Trade-offs

- **ESM backend.** The AI SDK and harness packages ship ESM only, so the NestJS API is built as ESM (`"type": "module"`, `nodenext`). It costs `.js` suffixes in imports; it avoids a CJS/ESM interop layer.
- **TypeScript 6.0.3 everywhere.** TypeScript 7 is out, but the Nest CLI depends on `~6.0`. One version across the repo keeps builds predictable.
- **Drizzle for Postgres.** Thin and SQL-shaped, little to explain. Messages are stored as AI SDK `UIMessage` parts in `jsonb`, so what is saved is exactly what the UI renders.
- **Migrations run on API startup.** A clean machine needs no extra step. Fine for one API instance; with several replicas I would move it to a deploy step.
- **Harness and model are fixed per chat once the first message is sent.** An agent session can't move between harnesses. Before the first message, the composer pickers can still change them.
- **API key reaches the sandbox as a runtime env var (baseline only).** It is never baked into an image or committed. Keeping the key out of the sandbox entirely is the first stretch goal I plan to do.
- **A chat's sandbox starts when the chat is opened**, not when it is created (empty chats cost nothing) and not on the first message (startup is hidden behind typing). Measured locally: ~0.5 s to ready.
- **A chat's state lives on per-chat Docker volumes, not in its container.** `/workspace` and `/home/node` are named volumes (`aw-chat-<chatId>-workspace|home`) that OpenSandbox creates on first use. Containers are disposable. OpenSandbox can only resume a *paused* sandbox; an *exited* one is `Terminated` for good. So a dead sandbox is replaced automatically, once, and the replacement mounts the same volumes: files survive. If the replacement fails, the chat shows an error with a Restart button and is never retried automatically (no restart loops). If OpenSandbox itself is unreachable, nothing is replaced, because a dead sandbox can't be told apart from a network blip.
  *Cost:* OpenSandbox has no API to delete a volume, so deleting a chat leaves its volumes behind; `pnpm clean:volumes` removes them. *Behind an interface:* `ChatStorage` (mount + restore), so the object-storage stretch goal (idle stop, seamless resume) can swap in without touching the sandbox lifecycle.
- **The Claude Code bridge (with the `claude` CLI) is pre-installed in the sandbox image.** Without it, the harness `pnpm install`s ~370 MB into every new chat's sandbox: the first message took 85 s to start streaming; now 2.6 s (first token 6.5 s). It lives in `/opt` with a symlink from the harness's bootstrap folder, so it isn't copied into each chat's home volume. The harness still runs its own bootstrap, which finds everything up to date, so a harness upgrade can't break it, only make it slow again until the image is rebuilt (`pnpm sandbox:image` takes the bridge files from the pinned package).
- **The agent session is parked after every turn and resumed on the next.** `session.detach()` returns resume state, stored in its own table (`agent_sessions`, never sent to the browser: it holds the key to reconnect to the bridge). Each turn resumes from it, so the agent keeps its memory across API restarts and, with the home volume, across sandbox replacement (both tested). If resuming fails, the turn starts a fresh session (the agent forgets, the chat still works) after stopping any leftover bridge that would hold its port.
- **Every answer's SSE stream is also written to Redis** (`resumable-stream`), and the chat row points at it while it streams. A refreshed page replays it from the start and keeps following it; the turn itself never depends on the browser connection. Loading history in the moment between "answer finished" and "answer saved" waits for the save, so a refresh never shows neither.
  *Limits:* stale stream pointers are cleared when the API starts, which assumes one API instance. A backend restart mid-answer loses that answer's unsaved part (handled in the edge-cases work).
- **Agent questions are host-answered tool calls** (the harness's `askUserQuestions`). The turn pauses with the question saved as an `input-available` tool part, and its session parked; answering sends the answered assistant message back and the harness continues the same turn into the same message. So a question survives a refresh and a backend restart (both tested). Only the latest message can be answered (server-checked), and the composer is disabled while a question waits. For Claude Code a free-form answer replaces the picked options, so the UI offers "Other…" as an alternative, not an addition.
- **The Files tab reads the sandbox on demand; it doesn't mirror it.** One `find` in the sandbox lists `/workspace` (~0.2 s), skipping `node_modules`, `.git` and build output, and capped at 5,000 entries; a file is read when selected. Binary files (a NUL byte in the first 8 KB, as git decides) and files over 512 KB are described, not shown. It refreshes when a turn ends and on demand, not live while the agent works: a file watcher in every sandbox wasn't worth it for a read-only view. It never starts a sandbox, and paths can't leave `/workspace`.
- **The preview loads the sandbox's port 8080 directly**, at the address OpenSandbox's Docker runtime publishes it on (`127.0.0.1:<random port>`, at its root). No proxy through the API: absolute asset paths and the dev server's hot-reload websocket work unchanged, so edits show up live. The API only tells the browser where that is and whether anything answers yet; the tab checks every 3 s until it does. The agent is told to start the dev server detached, so it outlives the turn. *Limits:* a replaced sandbox starts without the dev server (the agent has to start it again), and the URL only works on the machine running Docker.
- **Each sandbox runs the agent as the unprivileged `node` user** with 2 CPUs and 4 GiB. Claude Code refuses to skip permission prompts as root, and it shouldn't run as root anyway.
- **OpenSandbox endpoints go through execd's port proxy on 127.0.0.1.** No container port is published on a public interface.
- **Open chat is kept in the URL hash.** A reload reopens it without a router dependency.

## What I cut

- **User login.** Not in the brief; this is a single-user local tool. Every chat belongs to the one local user.
  *Risk:* anyone who can reach the API could start sandboxes that run code. *Mitigation:* the API and sandbox ports bind to `127.0.0.1` only.
  *With more time:* a `userId` on chats, with session auth or an OIDC reverse proxy in front.
- **Broad unit tests.** Tests target what breaks quietly: persistence and the turn loop's edge cases (stop mid-tool-call, resume after refresh, pending question across reload, dead sandbox, backend restart mid-turn). They run against the real Postgres and Redis with a fake harness: no model calls, fast and free. One real end-to-end run lives in `pnpm measure`. The UI is checked by hand against the must-have checklist in `docs/PLAN.md`. No component tests, no tests for thin controllers.

## With another week

_To be filled in at the end._
