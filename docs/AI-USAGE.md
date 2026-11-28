# How I used AI

**Tool:** Claude Code (Claude Opus 5.5) in the terminal, with its Chrome extension for testing in the browser. I come from the backend, with some frontend experience, and had never worked with agent harnesses before, so I used it as a pair programmer and a fast reader of unfamiliar code.

**How we split the work.** I set the plan and the rules first (`docs/PLAN.md`):
- every point of the brief classified;
- small commits, minimal code;
- a stop at each checkpoint for me to test and review.

Claude wrote most of the code and drafts of the docs. I reviewed each phase, tested it in the app and pushed back where I disagreed. Several decisions came from that back-and-forth:
- Auto-replacing a dead sandbox once before showing an error.
- Asking "why not restart the dead container?", which led to per-chat volumes once we found OpenSandbox can't restart an exited sandbox.
- Putting storage behind an interface, for a later object-storage version.
- The `start-server.sh` design, so a replaced sandbox brings the app back.

## Where it helped most

- **Reading the libraries.** The harness, OpenSandbox and resumable-stream packages are new and lightly documented. Claude read their source in `node_modules` to answer concrete questions. It found:
  - the SDK's own `onStepEnd` for saving partial answers;
  - `hostDisconnectTimeoutMs` for orphaned turns;
  - that OpenSandbox publishes the dev server's port directly, so the preview needs no proxy;
  - that the OpenCode adapter has no OpenRouter support, and how to work around it.
- **Measuring instead of guessing.** It timed things before optimising them. The first answer took 85 s because the harness installed its bridge into every sandbox, so the bridge is now pre-installed: 3 s. It also checked the logs and the database after each change instead of assuming it worked.
- **Testing edge cases for real.** It killed the API with `kill -9` and the sandbox with `docker kill` mid-turn, restarted Redis and Postgres under the running API, and drove the browser. That's how most of the bugs below were found.

## Where it got in the way, and what I learned

- **Bugs it introduced, found by testing.** These were caught by its own checks, the integration tests, or my testing:
  - Sending a message silently reset the chat's agent and model: the composer's form reset reached the pickers' hidden `<select>`.
  - A question could be marked "Interrupted" when it arrived as a dynamic tool part.
  - A stale `SANDBOX_IMAGE` in my `.env` kept new chats on the old image.
  - A long-running dev watcher served stale code after a tsconfig change, so one measurement probe ran old code.

  Each was caught before I relied on the feature, but it taught me to re-test after every change, not just the new feature.
- **Its knowledge lags the libraries and models.** Model names on OpenRouter had moved past what it knew, so it checked the live model list. Its prices came from a reference it loaded, not from memory. And the two harnesses report token usage differently, which it only noticed because one number looked impossible.
- **Cost.** My key has credit, so I asked it to keep real model calls tiny and few. It mostly used one-line prompts and the cheapest models, and the integration tests use a fake agent, so they never call a model. What a turn costs is measured in [NUMBERS.md](NUMBERS.md).
- **One thing it couldn't explain:** a test chat disappeared during testing, and it couldn't find the cause. It checked that the test suite and the measure script don't touch the dev database, and said so rather than guessing.

I've read every line in this repo and can explain it. Where I'd have done something differently, the reason is in [DECISIONS.md](../DECISIONS.md).
