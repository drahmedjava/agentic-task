import type { LanguageModelUsage } from 'ai';
import { costOf, priceOf, type Tokens } from '../agents/prices.js';

/** What a reply cost, per model: saved on the message (metadata.usage) and shown on hover. */
export type ReplyUsage = {
  models: Array<Tokens & { model: string; cost: number | null }>;
  /** Our total, from our price table (models we have no price for are left out). */
  cost: number;
  /** The last call's input against its model's context window. */
  context: { used: number; limit: number } | null;
  /**
   * The harness's own cost figure, as it reports it: kept as raw data, not shown. Claude
   * Code reports a running total for its whole session (so per reply only on a session's
   * first reply); OpenCode prices with its own model catalogue.
   */
  harnessCost?: number;
};

/**
 * Harnesses disagree on `inputTokens`: most include cached tokens (the AI SDK convention),
 * OpenCode sometimes counts only uncached ones. Tell them apart by whether the cache fits.
 */
export function tokensOf(usage: LanguageModelUsage): Tokens {
  const cacheRead = usage.inputTokenDetails?.cacheReadTokens ?? 0;
  const cacheWrite = usage.inputTokenDetails?.cacheWriteTokens ?? 0;
  const inputTokens = usage.inputTokens ?? 0;
  const input = inputTokens >= cacheRead + cacheWrite ? inputTokens - cacheRead - cacheWrite : inputTokens;
  return { input, cacheRead, cacheWrite, output: usage.outputTokens ?? 0 };
}

/** Adds up a reply's model calls (finish-step parts), starting from what it already had. */
export class UsageMeter {
  private readonly models = new Map<string, Tokens & { cost: number | null }>();
  private context: ReplyUsage['context'] = null;
  private reported: number | undefined;

  /** A reply continued after a question keeps counting from its saved usage. */
  constructor(previous?: ReplyUsage) {
    for (const { model, ...t } of previous?.models ?? []) this.models.set(model, t);
    this.context = previous?.context ?? null;
    this.reported = previous?.harnessCost;
  }

  /** One model call. Each call is priced on its own (some prices depend on its size). */
  step(model: string, usage: LanguageModelUsage) {
    const t = tokensOf(usage);
    const price = priceOf(model);
    const cost = price ? costOf(price, t) : null;
    const row = this.models.get(model) ?? { input: 0, cacheRead: 0, cacheWrite: 0, output: 0, cost: price ? 0 : null };
    this.models.set(model, {
      input: row.input + t.input,
      cacheRead: row.cacheRead + t.cacheRead,
      cacheWrite: row.cacheWrite + t.cacheWrite,
      output: row.output + t.output,
      cost: row.cost === null || cost === null ? null : row.cost + cost,
    });
    if (price) this.context = { used: t.input + t.cacheRead + t.cacheWrite, limit: price.context };
  }

  /** What the harness itself reports, if anything (see `harnessCost`). */
  reportCost(cost: number | undefined) {
    if (cost !== undefined) this.reported = (this.reported ?? 0) + cost;
  }

  toJSON(): ReplyUsage {
    const models = [...this.models].map(([model, t]) => ({ model, ...t }));
    return {
      models,
      cost: models.reduce((sum, m) => sum + (m.cost ?? 0), 0),
      context: this.context,
      ...(this.reported !== undefined ? { harnessCost: this.reported } : {}),
    };
  }
}
