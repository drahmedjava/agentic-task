import type { UIMessage } from 'ai'
import { ArrowRightLeft } from 'lucide-react'
import type { Agent } from '@/lib/api'

type Switch = { from: { harness: string; model: string }; to: { harness: string; model: string } }

/** "Switched to OpenCode · DeepSeek V4.1 Flash": where the chat changed agent or model. */
export function SwitchDivider({ message, agents }: { message: UIMessage; agents: Agent[] }) {
  const part = message.parts.find((p) => p.type === 'data-switch') as { data: Switch } | undefined
  if (!part) return null
  const agent = agents.find((a) => a.id === part.data.to.harness)
  const model = agent?.models.find((m) => m.id === part.data.to.model)
  return (
    <div className="flex items-center gap-3 text-xs text-muted-foreground">
      <span className="h-px flex-1 bg-border" />
      <ArrowRightLeft className="size-3.5" />
      <span>
        Switched to {agent?.label ?? part.data.to.harness} · {model?.label ?? part.data.to.model}. Files stay; the new
        agent gets a summary of the chat.
      </span>
      <span className="h-px flex-1 bg-border" />
    </div>
  )
}
