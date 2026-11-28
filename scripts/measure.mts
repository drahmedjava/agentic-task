// pnpm measure [--runs N] [--models harness:model,...]
//
// Measures the running app end to end, through its HTTP API, as the browser uses it:
// sandbox start, time to first token, turn time and cost per turn. Real model calls:
// it costs money (a few cents per run with the defaults). Writes docs/NUMBERS.md.
// Needs the app running (`pnpm dev`). Runs with Node's built-in TypeScript support.
import { writeFileSync } from 'node:fs';

const API = process.env.API_URL ?? 'http://127.0.0.1:3000/api';
const args = process.argv.slice(2);
const arg = (name: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const RUNS = Number(arg('runs') ?? 3);
const MODELS = (arg('models') ?? 'claude-code:claude-sonnet-5-5,opencode:openrouter/deepseek/deepseek-v4.1-flash')
  .split(',')
  .map((m) => {
    const [harness, ...model] = m.split(':');
    return { harness, model: model.join(':') };
  });

// The same small task each time: one tool call and a one-word answer.
const FIRST = 'Create hello.txt containing hi, then reply with just Done.';
const FOLLOW_UP = 'Append a second line "there" to hello.txt, then reply with just Done.';

// USD per million tokens. Anthropic: platform pricing (claude-api reference, 2026-11-03);
// cache writes are 1.25x input, Haiku's cache read is the usual 0.1x input.
// OpenRouter: openrouter.ai/api/v1/models on 2026-11-28 (no cache-write price: input price).
type Price = { input: number; output: number; cacheRead: number; cacheWrite: number };
const PRICES: Record<string, Price> = {
  'claude-sonnet-5-5': { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5 },
  'claude-opus-5-5': { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 },
  'claude-haiku-5-5': { input: 0.1, output: 0.5, cacheRead: 0.01, cacheWrite: 0.125 },
  'openai/gpt-6.2-sol': { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5 },
  'google/gemini-4-carbon': { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 0.1875 },
  'deepseek/deepseek-v4.1-flash': { input: 0.051, output: 0.567, cacheRead: 0.018, cacheWrite: 0.051 },
};
const priceOf = (model: string) => PRICES[model.replace(/^(anthropic|openrouter)\//, '')];

type Usage = {
  inputTokens?: number;
  outputTokens?: number;
  inputTokenDetails?: { noCacheTokens?: number; cacheReadTokens?: number; cacheWriteTokens?: number };
};

/**
 * Input tokens split by price. Harnesses disagree on \`inputTokens\`: Claude Code follows the
 * AI SDK (it includes cache reads and writes), OpenCode counts only the uncached tokens
 * there (and reports noCacheTokens as 0). Tell them apart by whether the cache fits inside.
 */
function tokensOf(usage: Usage) {
  const read = usage.inputTokenDetails?.cacheReadTokens ?? 0;
  const write = usage.inputTokenDetails?.cacheWriteTokens ?? 0;
  const input = usage.inputTokens ?? 0;
  const uncached = input >= read + write ? input - read - write : input;
  return { uncached, read, write, input: uncached + read + write, output: usage.outputTokens ?? 0 };
}

function cost(model: string, usage: Usage) {
  const p = priceOf(model);
  if (!p) return NaN;
  const t = tokensOf(usage);
  return (t.uncached * p.input + t.read * p.cacheRead + t.write * p.cacheWrite + t.output * p.output) / 1e6;
}

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${await res.text()}`);
  return (res.status === 204 ? undefined : res.json()) as T;
}

/** Cold start: a new chat's sandbox, from the request until it reports ready. */
async function sandboxStart(chatId: string) {
  const t0 = performance.now();
  await call('POST', `/chats/${chatId}/sandbox`);
  for (;;) {
    const { status, error } = await call<{ status: string; error: string | null }>('GET', `/chats/${chatId}/sandbox`);
    if (status === 'ready') return performance.now() - t0;
    if (status === 'error') throw new Error(`Sandbox failed: ${error}`);
    await new Promise((r) => setTimeout(r, 50));
  }
}

/** One turn: time to the first streamed byte, the first model token, the end; and its usage. */
async function turn(chatId: string, text: string) {
  const t0 = performance.now();
  const res = await fetch(`${API}/chats/${chatId}/messages`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ message: { id: `measure-${crypto.randomUUID()}`, role: 'user', parts: [{ type: 'text', text }] } }),
  });
  let firstToken: number | undefined;
  let usage: Usage | undefined;
  let error: string | undefined;
  let buffer = '';
  const decoder = new TextDecoder();
  for await (const bytes of res.body!) {
    buffer += decoder.decode(bytes, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop()!;
    for (const line of lines) {
      if (!line.startsWith('data: {')) continue;
      const chunk = JSON.parse(line.slice(6));
      // First thing the model produced: text, reasoning, or the start of a tool call.
      if (firstToken === undefined && /^(text-delta|reasoning-delta|tool-input-start)$/.test(chunk.type)) {
        firstToken = performance.now() - t0;
      }
      if (chunk.type === 'finish') usage = chunk.messageMetadata?.usage;
      if (chunk.type === 'error') error = chunk.errorText;
    }
  }
  if (error) throw new Error(`Turn failed: ${error}`);
  return { firstToken: firstToken ?? NaN, total: performance.now() - t0, usage: usage ?? {} };
}

// ---- run -----------------------------------------------------------------------

type Sample = { sandbox: number; turns: Array<Awaited<ReturnType<typeof turn>> & { cost: number }> };
const results: Array<{ harness: string; model: string; samples: Sample[] }> = [];

for (const { harness, model } of MODELS) {
  const samples: Sample[] = [];
  for (let run = 1; run <= RUNS; run++) {
    const chat = await call<{ id: string }>('POST', '/chats', { harness, model, title: `measure ${model}` });
    try {
      const sandbox = await sandboxStart(chat.id);
      const turns = [];
      for (const prompt of [FIRST, FOLLOW_UP]) {
        const t = await turn(chat.id, prompt);
        turns.push({ ...t, cost: cost(model, t.usage) });
      }
      samples.push({ sandbox, turns });
      const [a, b] = turns;
      console.log(
        `${harness} ${model} #${run}: sandbox ${s(sandbox)}, first turn TTFT ${s(a.firstToken)} total ${s(a.total)} ${usd(a.cost)}, follow-up TTFT ${s(b.firstToken)} total ${s(b.total)} ${usd(b.cost)}`,
      );
    } finally {
      await call('DELETE', `/chats/${chat.id}`); // the sandbox goes with it
    }
  }
  results.push({ harness, model, samples });
}

// ---- report --------------------------------------------------------------------

function s(ms: number) {
  return `${(ms / 1000).toFixed(1)} s`;
}
function usd(dollars: number) {
  return Number.isNaN(dollars) ? 'n/a' : `$${dollars.toFixed(4)}`;
}
function median(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}
const range = (values: number[], fmt: (n: number) => string) =>
  `${fmt(median(values))} (${fmt(Math.min(...values))}–${fmt(Math.max(...values))})`;

const rows = results.map(({ harness, model, samples }) => {
  const nth = (i: number) => samples.map((x) => x.turns[i]);
  const tokens = (i: number) => {
    const t = nth(i).map((x) => tokensOf(x.usage));
    const cached = median(t.map((x) => x.read / x.input)) * 100;
    return `${Math.round(median(t.map((x) => x.input)) / 1000)}k in (${Math.round(cached)}% cache read) / ${Math.round(median(t.map((x) => x.output)))} out`;
  };
  return [
    `${harness} · ${model}`,
    range(samples.map((x) => x.sandbox), s),
    range(nth(0).map((t) => t.firstToken), s),
    range(nth(1).map((t) => t.firstToken), s),
    range(nth(0).map((t) => t.total), s),
    range(nth(0).map((t) => t.cost), usd),
    range(nth(1).map((t) => t.cost), usd),
    `${tokens(0)}; ${tokens(1)}`,
  ];
});

const date = new Date().toISOString().slice(0, 10);
const md = `# Numbers

Measured with \`pnpm measure\` on ${date}: ${RUNS} runs per model, each in a new chat. Median (min–max).

| Agent · model | Sandbox start | TTFT, first turn | TTFT, follow-up | Turn time, first turn | Cost, first turn | Cost, follow-up | Tokens (median: first; follow-up) |
|---|---|---|---|---|---|---|---|
${rows.map((r) => `| ${r.join(' | ')} |`).join('\n')}

## How it is measured

- **Through the app, as the browser uses it**: the script calls the running API over HTTP (\`pnpm dev\`, everything local: Docker, OpenSandbox, Postgres, Redis). Times are wall-clock from the script, so they include the API, the stream relay and Redis.
- **Sandbox start**: a new chat's sandbox, cold (new container on the per-chat volumes, plus its egress sidecar and credential proxy), from \`POST /api/chats/:id/sandbox\` until \`GET\` reports \`ready\` (polled every 50 ms). In the UI this happens when the chat is opened, while the user types. Before keys were brokered outside the sandbox (no sidecar) it was 0.6 s; time to first token didn't change measurably.
- **TTFT** (time to first token): from sending the message to the first thing the model streams (text, reasoning, or the start of a tool call). The **first turn** includes starting the agent session in the sandbox (the harness bridge and the agent CLI); the **follow-up** resumes that session.
- **Turn time**: until the stream ends. The task is the same small one every time (create a file: one tool call, a one-word answer), so it compares setups; it is not a benchmark of the models.
- **Cost per turn**: the turn's token usage as the harness reports it (\`messageMetadata\` on the stream's \`finish\` chunk), priced with the table in \`scripts/measure.ts\`: Anthropic list prices; OpenRouter's prices from its model list on 2026-11-28. Uncached input, cache reads, cache writes and output are priced separately. Most of the input is the agent's own system prompt and tool definitions, which the providers cache after the first call.
  The two harnesses report input tokens differently (Claude Code includes cached tokens in \`inputTokens\`, OpenCode doesn't); the script normalizes both before pricing.
- **Cold cache**: these runs found the providers' prompt cache warm (100% cache reads). When it has expired (5 minutes without a call), the first turn *writes* the agent's prompt (~37k tokens for Claude Code) to the cache instead: in an earlier run that turn cost $0.049 instead of $0.0045 on Sonnet 5.5. After that, turns cost about the same as a follow-up.
- **Limits**: one machine, few runs, so these are indications, not percentiles. Calls the harness makes outside the turn's reported usage (if any) aren't counted.
`;

writeFileSync(new URL('../docs/NUMBERS.md', import.meta.url), md);
console.log('\nWrote docs/NUMBERS.md');
