import { describe, expect, it } from 'vitest';
import { costOf, PRICES, priceOf } from '../agents/prices.js';
import { tokensOf, UsageMeter } from './usage.js';

// Expected values are worked out by hand from Anthropic's price list (USD per million
// tokens): Sonnet 5.5 $2 input, $10 output, $0.10 cache read, $2.50 cache write (5 min);
// Haiku 5.5 $0.10 / $0.50 / $0.01 / $0.125, and 5x that above 100k input tokens.
const usage = (input: number, cacheRead: number, cacheWrite: number, output: number) => ({
  inputTokens: input + cacheRead + cacheWrite,
  inputTokenDetails: { noCacheTokens: input, cacheReadTokens: cacheRead, cacheWriteTokens: cacheWrite },
  outputTokens: output,
  outputTokenDetails: { textTokens: output, reasoningTokens: 0 },
  totalTokens: input + cacheRead + cacheWrite + output,
});

describe('costs match the price list', () => {
  it('prices each kind of token at its own rate', () => {
    // 3.1k in, 38k cache read, 4.2k cache write, 2.6k out (the brief's wireframe row)
    // = 3100×2 + 38000×0.10 + 4200×2.50 + 2600×10 = 46,500 per million = $0.0465
    expect(costOf(PRICES['claude-sonnet-5-5'], { input: 3100, cacheRead: 38_000, cacheWrite: 4200, output: 2600 })).toBeCloseTo(0.0465, 10);
  });

  it('charges Haiku 5.5 five times as much for a request over 100k input tokens', () => {
    const small = { input: 50_000, cacheRead: 0, cacheWrite: 0, output: 1000 }; // 50000×0.10 + 1000×0.50 = $0.0055
    const large = { input: 120_000, cacheRead: 0, cacheWrite: 0, output: 1000 }; // 5 × (120000×0.10 + 1000×0.50) = $0.0625
    expect(costOf(PRICES['claude-haiku-5-5'], small)).toBeCloseTo(0.0055, 10);
    expect(costOf(PRICES['claude-haiku-5-5'], large)).toBeCloseTo(0.0625, 10);
  });

  it('finds prices with or without the provider prefix', () => {
    expect(priceOf('anthropic/claude-opus-5-5')).toBe(PRICES['claude-opus-5-5']);
    expect(priceOf('openrouter/deepseek/deepseek-v4.1-flash')).toBe(PRICES['deepseek/deepseek-v4.1-flash']);
    expect(priceOf('some/unknown-model')).toBeUndefined();
  });

  it('reads both ways harnesses count input tokens', () => {
    expect(tokensOf(usage(4, 36_586, 115, 81))).toEqual({ input: 4, cacheRead: 36_586, cacheWrite: 115, output: 81 });
    // OpenCode sometimes counts only uncached tokens in inputTokens (86 here, with 7,936 read from cache).
    const opencode = { inputTokens: 86, inputTokenDetails: { noCacheTokens: 0, cacheReadTokens: 7936, cacheWriteTokens: 0 }, outputTokens: 4 };
    expect(tokensOf(opencode as never)).toEqual({ input: 86, cacheRead: 7936, cacheWrite: 0, output: 4 });
  });

  it('adds up a reply per model, prices each call, and keeps counting after a question', () => {
    const meter = new UsageMeter();
    meter.step('claude-sonnet-5-5', usage(2, 13_066, 5227, 59)); // $0.0144 (2×2 + 13066×0.10 + 5227×2.50 + 59×10)
    meter.step('claude-sonnet-5-5', usage(2, 18_293, 74, 4)); // $0.00205
    meter.step('claude-haiku-5-5', usage(900, 0, 0, 200)); // $0.00019
    meter.step('mystery-model', usage(10, 0, 0, 10)); // no price: shown, left out of the total
    const first = meter.toJSON();
    expect(first.models.map((m) => m.model)).toEqual(['claude-sonnet-5-5', 'claude-haiku-5-5', 'mystery-model']);
    expect(first.models[0]).toMatchObject({ input: 4, cacheRead: 31_359, cacheWrite: 5301, output: 63 });
    expect(first.models[0].cost).toBeCloseTo((4 * 2 + 31_359 * 0.1 + 5301 * 2.5 + 63 * 10) / 1e6, 10);
    expect(first.models[2].cost).toBeNull();
    expect(first.cost).toBeCloseTo(first.models[0].cost! + first.models[1].cost!, 10);
    expect(first.context).toEqual({ used: 900, limit: 1_000_000 }); // the last priced call

    // The user answers a question: the same reply goes on, and its usage keeps adding up.
    const next = new UsageMeter(first);
    next.step('claude-sonnet-5-5', usage(0, 1000, 0, 0)); // +$0.0001
    next.reportCost(0.02);
    expect(next.toJSON().cost).toBeCloseTo(first.cost + 0.0001, 10);
    expect(next.toJSON().harnessCost).toBe(0.02);
  });
});
