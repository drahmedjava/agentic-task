import { RotateCw } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import type { SandboxState } from '@/lib/api'
import { cn } from '@/lib/utils'

const dot = {
  starting: 'bg-amber-500 animate-pulse',
  ready: 'bg-emerald-500',
  error: 'bg-red-500',
  stopped: 'bg-muted-foreground',
}

/** Header badge: ● starting / ready / error, with a restart button on error. */
export function SandboxBadge({ state, onRestart }: { state: SandboxState | null; onRestart: () => void }) {
  const status = state?.status ?? 'starting'
  const badge = (
    <Badge variant="outline" className="gap-1.5">
      <span className={cn('size-2 rounded-full', dot[status])} />
      {status}
    </Badge>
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
