import type { UIMessage } from 'ai'
import { CircleDot } from 'lucide-react'
import { HoverCard, HoverCardContent, HoverCardTrigger } from '@/components/ui/hover-card'

/** What a reply cost, per model, as the API computes it (apps/api/src/turns/usage.ts). */
export type ReplyUsage = {
  models: Array<{ model: string; input: number; cacheRead: number; cacheWrite: number; output: number; cost: number | null }>
  cost: number
  context: { used: number; limit: number } | null
  reportedCost?: number
}

export const usageOf = (message: UIMessage) => (message.metadata as { usage?: ReplyUsage } | undefined)?.usage

/**
 * Under each reply: "◎ 48.2k tokens · $0.084". Hovering opens "Usage for this reply",
 * as in the brief's wireframe: tokens and cost per model, then the context used.
 */
export function ReplyUsageBadge({ usage }: { usage: ReplyUsage }) {
  const tokens = usage.models.reduce((n, m) => n + m.input + m.cacheRead + m.cacheWrite + m.output, 0)
  return (
    <HoverCard openDelay={150}>
      <HoverCardTrigger asChild>
        <button
          className="ml-auto flex items-center gap-1 text-xs font-medium text-indigo-600 dark:text-indigo-400"
          aria-label="Usage for this reply"
        >
          <CircleDot className="size-3.5" />
          {compact(tokens)} tokens · {dollars(usage.cost)}
        </button>
      </HoverCardTrigger>
      <HoverCardContent align="end" className="w-96 p-4">
        <p className="mb-2 text-sm font-medium">Usage for this reply</p>
        <table className="w-full text-xs tabular-nums">
          <thead className="text-[11px] tracking-wide text-muted-foreground uppercase">
            <tr className="border-b">
              <th className="py-1.5 text-left font-medium">Model</th>
              <th className="text-right font-medium">In</th>
              <th className="text-right font-medium">Cache R/W</th>
              <th className="text-right font-medium">Out</th>
              <th className="text-right font-medium">$</th>
            </tr>
          </thead>
          <tbody>
            {usage.models.map((m) => (
              <tr key={m.model} className="border-b last:border-0">
                <td className="py-1.5 text-left" title={m.model}>
                  {shortModel(m.model)}
                </td>
                <td className="text-right">{compact(m.input)}</td>
                <td className="text-right">
                  {compact(m.cacheRead)} / {compact(m.cacheWrite)}
                </td>
                <td className="text-right">{compact(m.output)}</td>
                <td className="text-right">{m.cost === null ? '–' : dollars(m.cost, false)}</td>
              </tr>
            ))}
          </tbody>
        </table>

        {usage.context && (
          <div className="mt-3 space-y-1.5">
            <div className="flex justify-between text-xs">
              <span>Context used</span>
              <span className="tabular-nums">
                {compact(usage.context.used)} / {compact(usage.context.limit)}
              </span>
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-muted">
              <div
                className="h-full rounded-full bg-indigo-600"
                style={{ width: `${Math.min(100, (usage.context.used / usage.context.limit) * 100)}%` }}
              />
            </div>
          </div>
        )}

        <p className="mt-3 text-[11px] leading-snug text-muted-foreground">
          Priced from our own per-model table.
          {usage.reportedCost !== undefined &&
            ` Total $${usage.cost.toFixed(4)}; the agent itself reports $${usage.reportedCost.toFixed(4)}. A small difference is its own side calls, which it doesn't itemize.`}
          {usage.models.some((m) => m.cost === null) && ' Models without a price (–) are left out of the total.'}
        </p>
      </HoverCardContent>
    </HoverCard>
  )
}

/** "claude-sonnet-5-5" → "sonnet-5-5"; "openrouter/deepseek/deepseek-v4.1-flash" → "deepseek-v4.1-flash". */
function shortModel(model: string) {
  return model.split('/').pop()!.replace(/^claude-/, '')
}

/** 85 · 3.1k · 38k · 1.2M */
export function compact(n: number) {
  if (n < 1000) return String(Math.round(n))
  if (n < 1_000_000) return `${(n / 1000).toFixed(n < 10_000 ? 1 : 0)}k`
  return `${(n / 1_000_000).toFixed(1)}M`
}

/** $0.084, and enough digits to show small amounts ($0.0004). */
export function dollars(amount: number, sign = true) {
  const digits = amount > 0 && amount < 0.001 ? 4 : 3
  return `${sign ? '$' : ''}${amount.toFixed(digits)}`
}
