# Numbers

Measured with `pnpm measure` on 2026-11-29: 3 runs per model, each in a new chat. Median (min–max).

| Agent · model | Sandbox start | TTFT, first turn | TTFT, follow-up | Turn time, first turn | Cost, first turn | Cost, follow-up | First turns: agent's own figure vs ours | Tokens (median: first; follow-up) |
|---|---|---|---|---|---|---|---|---|
| claude-code · claude-sonnet-5-5 | 5.4 s (5.1 s–5.6 s) | 6.9 s (6.8 s–7.0 s) | 3.5 s (3.2 s–3.7 s) | 9.2 s (9.2 s–9.6 s) | $0.0045 ($0.0045–$0.0045) | $0.0044 ($0.0044–$0.0053) | $0.0047 vs $0.0045, $0.0047 vs $0.0045, $0.0046 vs $0.0045 | 37k in (100% cache read) / 85 out; 37k in (100% cache read) / 66 out |
| opencode · openrouter/deepseek/deepseek-v4.1-flash | 5.2 s (5.1 s–5.2 s) | 5.8 s (5.6 s–8.2 s) | 1.4 s (1.3 s–3.5 s) | 8.3 s (6.9 s–9.0 s) | $0.0003 ($0.0003–$0.0004) | $0.0005 ($0.0005–$0.0005) | $0.0009 vs $0.0004, $0.0001 vs $0.0003, $0.0001 vs $0.0003 | 16k in (99% cache read) / 67 out; 24k in (98% cache read) / 130 out |

## How it is measured

- **Through the app, as the browser uses it**: the script calls the running API over HTTP (`pnpm dev`, everything local: Docker, OpenSandbox, Postgres, Redis). Times are wall-clock from the script, so they include the API, the stream relay and Redis.
- **Sandbox start**: a new chat's sandbox, cold (new container on the per-chat volumes, plus its egress sidecar and credential proxy), from `POST /api/chats/:id/sandbox` until `GET` reports `ready` (polled every 50 ms). In the UI this happens when the chat is opened, while the user types. Before keys were brokered outside the sandbox (no sidecar) it was 0.6 s; time to first token didn't change measurably.
- **TTFT** (time to first token): from sending the message to the first thing the model streams (text, reasoning, or the start of a tool call). The **first turn** includes starting the agent session in the sandbox (the harness bridge and the agent CLI); the **follow-up** resumes that session.
- **Turn time**: until the stream ends. The task is the same small one every time (create a file: one tool call, a one-word answer), so it compares setups; it is not a benchmark of the models.
- **Cost per turn**: what the app itself shows for the reply: every model call's tokens (as the harness reports them), priced by the API with its own table (`apps/api/src/agents/prices.ts`: Anthropic list prices; OpenRouter's prices from its model list on 2026-11-28). Uncached input, cache reads, cache writes and output are priced separately. Most of the input is the agent's own system prompt and tool definitions, which the providers cache after the first call.
  The harnesses report input tokens differently (Claude Code includes cached tokens in `inputTokens`, OpenCode sometimes doesn't); the API normalizes them before pricing.
- **Cross-check**: Claude Code and OpenCode report a cost figure of their own, compared on each chat's first turn. Claude Code's (a running total for its session, so only a first turn compares directly) comes out about $0.0001 above ours: a small side call of its own that its stream doesn't itemize. OpenCode prices with its own model catalogue, so for OpenRouter models it can differ from OpenRouter's list prices, which our table uses (OpenRouter's actual price can also depend on the provider it routes to). Our Anthropic prices are checked against the price list by unit tests (`apps/api/src/turns/usage.test.ts`).
- **Cold cache**: these runs found the providers' prompt cache warm (100% cache reads). When it has expired (5 minutes without a call), the first turn *writes* the agent's prompt (~37k tokens for Claude Code) to the cache instead: in an earlier run that turn cost $0.049 instead of $0.0045 on Sonnet 5.5. After that, turns cost about the same as a follow-up.
- **Limits**: one machine, few runs, so these are indications, not percentiles. Calls the harness makes outside the turn's reported usage (if any) aren't counted.
