// Our own price table (USD per million tokens) and each model's context window.
// Anthropic: its published prices (cache writes are 5-minute writes, 1.25x input), checked
// on 2026-11-28; Haiku 5.5 costs 5x for requests over 100k input tokens. OpenRouter: its
// model list (openrouter.ai/api/v1/models) on 2026-11-28.
// No imports and only plain TypeScript, so scripts can import this file directly.

export type Price = {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  /** Context window, in tokens. */
  context: number;
  /** A higher rate for requests with more input than `over` tokens: all prices times `factor`. */
  longContext?: { over: number; factor: number };
};

export const PRICES: Record<string, Price> = {
  'claude-sonnet-5-5': { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5, context: 1_000_000 },
  'claude-opus-5-5': { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5, context: 1_000_000 },
  'claude-haiku-5-5': {
    input: 0.1,
    output: 0.5,
    cacheRead: 0.01,
    cacheWrite: 0.125,
    context: 1_000_000,
    longContext: { over: 100_000, factor: 5 },
  },
  'openai/gpt-6.2-sol': { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5, context: 1_050_000 },
  'google/gemini-4-carbon': { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 0.1875, context: 1_048_576 },
  'deepseek/deepseek-v4.1-flash': { input: 0.051, output: 0.567, cacheRead: 0.018, cacheWrite: 0.051, context: 1_048_576 },
};

/** Harnesses name models with or without a provider prefix: "anthropic/claude-…", "openrouter/…". */
export function priceOf(model: string): Price | undefined {
  return PRICES[model.replace(/^(anthropic|openrouter)\//, '')];
}

/** One model call's tokens, split the way providers price them. */
export type Tokens = { input: number; cacheRead: number; cacheWrite: number; output: number };

export function costOf(price: Price, t: Tokens): number {
  const total = t.input + t.cacheRead + t.cacheWrite;
  const f = price.longContext && total > price.longContext.over ? price.longContext.factor : 1;
  return (f * (t.input * price.input + t.cacheRead * price.cacheRead + t.cacheWrite * price.cacheWrite + t.output * price.output)) / 1e6;
}
