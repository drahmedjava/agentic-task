import { useEffect, useState } from 'react'
import type { UIMessage } from 'ai'
import { Timer } from 'lucide-react'

/** How long the agent worked on a reply, as the API saves it (apps/api/src/turns/worked.ts). */
export type Worked = { ms: number; since: number | null }

export const workedOf = (message: UIMessage) => (message.metadata as { worked?: Worked } | undefined)?.worked

/**
 * "⏱ Worked for 1m 12s". While the agent works it counts up from when the turn started on
 * the server, so a refreshed page shows the right time too.
 */
export function WorkedFor({ worked, live }: { worked: Worked; live: boolean }) {
  const ticking = live && worked.since !== null
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    if (!ticking) return
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [ticking])

  const ms = ticking ? worked.ms + Math.max(0, now - worked.since!) : worked.ms
  return (
    <span className="flex items-center gap-1 text-xs text-muted-foreground tabular-nums">
      <Timer className="size-3.5" />
      {ticking ? 'Working for' : 'Worked for'} {duration(ms)}
    </span>
  )
}

/** 8s · 1m 12s · 1h 5m */
export function duration(ms: number) {
  const s = Math.round(ms / 1000)
  if (s < 60) return `${s}s`
  if (s < 3600) return `${Math.floor(s / 60)}m ${s % 60}s`
  return `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`
}
