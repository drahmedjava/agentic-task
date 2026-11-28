import { RotateCw } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import type { SandboxState } from '@/lib/api'
import { cn } from '@/lib/utils'

// One colour per sandbox status, for the sidebar and the header.
const styles = {
  starting: { dot: 'bg-amber-500 animate-pulse', pill: 'border-amber-200 bg-amber-50 text-amber-800' },
  ready: { dot: 'bg-emerald-500', pill: 'border-emerald-200 bg-emerald-50 text-emerald-800' },
  error: { dot: 'bg-red-500', pill: 'border-red-200 bg-red-50 text-red-700' },
  stopped: { dot: 'bg-slate-400', pill: 'border-slate-200 bg-slate-50 text-slate-600' },
}

/** ● status, coloured by state. */
export function StatusPill({ status }: { status: keyof typeof styles }) {
  return (
    <Badge variant="outline" className={cn('gap-1.5', styles[status].pill)}>
      <span className={cn('size-2 rounded-full', styles[status].dot)} />
      {status}
    </Badge>
  )
}

/** Header badge: ● starting / ready / error, with a restart button on error. */
export function SandboxBadge({ state, onRestart }: { state: SandboxState | null; onRestart: () => void }) {
  const status = state?.status ?? 'starting'
  const badge = (
<StatusPill status={status} />
  )

  if (status !== 'error') return badge
  return (
    <span className="flex items-center gap-1">
      <Tooltip>
        <TooltipTrigger asChild>{badge}</TooltipTrigger>
        <TooltipContent className="max-w-xs">{state?.error}</TooltipContent>
      </Tooltip>
      <Button variant="ghost" size="icon-sm" onClick={onRestart} aria-label="Restart sandbox">
        <RotateCw />
      </Button>
    </span>
  )
}
