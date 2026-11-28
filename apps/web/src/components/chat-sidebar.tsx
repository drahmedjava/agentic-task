import { useEffect, useRef, useState } from 'react'
import { MoreHorizontal, Plus } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { StatusPill } from '@/components/sandbox-badge'
import type { Agent, ChatSummary } from '@/lib/api'
import { cn } from '@/lib/utils'

type Props = {
  chats: ChatSummary[]
  agents: Agent[] // for the agent and model names on each chat
  activeId: string | null
  onNew: () => void
  onOpen: (id: string) => void
  onRename: (id: string, title: string) => void
  onDelete: (id: string) => void
}

export function ChatSidebar({ chats, agents, activeId, onNew, onOpen, onRename, onDelete }: Props) {
  const [editingId, setEditingId] = useState<string | null>(null)
  const [deleting, setDeleting] = useState<ChatSummary | null>(null)

  return (
    <aside className="flex min-h-0 flex-col gap-2 border-r bg-sidebar p-3">
      <Button onClick={onNew}>
        <Plus /> New chat
      </Button>

      <nav className="flex min-h-0 flex-col gap-1 overflow-y-auto">
        {chats.map((chat) => (
          <div
            key={chat.id}
            className={cn(
              'group flex items-start gap-1 rounded-md p-2 hover:bg-sidebar-accent',
              chat.id === activeId && 'bg-sidebar-selected shadow-sm hover:bg-sidebar-selected',
            )}
          >
            {editingId === chat.id ? (
              <RenameInput
                initial={chat.title}
                onDone={(title) => {
                  setEditingId(null)
                  if (title && title !== chat.title) onRename(chat.id, title)
                }}
              />
            ) : (
              <button className="flex min-w-0 flex-1 flex-col gap-1 text-left" onClick={() => onOpen(chat.id)}>
                <span className="truncate text-sm">{chat.title}</span>
                <span className="flex flex-wrap gap-1">
                  <AgentBadges agents={agents} chat={chat} />
                  {chat.sandboxStatus && <StatusPill status={chat.sandboxStatus} />}
                  {/* Last 6 characters of the OpenSandbox id: enough to match the container in Docker. */}
                  {chat.sandboxId && (
                    <Badge variant="outline" className="font-mono" title={`Sandbox ${chat.sandboxId}`}>
                      {chat.sandboxId.slice(-6)}
                    </Badge>
                  )}
                </span>
              </button>
            )}

            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon-sm" className="opacity-0 group-hover:opacity-100" aria-label="Chat actions">
                  <MoreHorizontal />
                </Button>
              </DropdownMenuTrigger>
              {/* Don't return focus to the trigger on close: it would steal focus from the rename input. */}
              <DropdownMenuContent align="end" onCloseAutoFocus={(e) => e.preventDefault()}>
                <DropdownMenuItem onSelect={() => setEditingId(chat.id)}>Rename</DropdownMenuItem>
                <DropdownMenuItem variant="destructive" onSelect={() => setDeleting(chat)}>
                  Delete
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        ))}
      </nav>

      <Dialog open={!!deleting} onOpenChange={(open) => !open && setDeleting(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete “{deleting?.title}”?</DialogTitle>
            <DialogDescription>Its messages and sandbox are deleted too. This can't be undone.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleting(null)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={() => {
                if (deleting) onDelete(deleting.id)
                setDeleting(null)
              }}
            >
              Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </aside>
  )
}

// Enter or blur saves, Escape cancels.
function RenameInput({ initial, onDone }: { initial: string; onDone: (title: string | null) => void }) {
  const [value, setValue] = useState(initial)
  const ref = useRef<HTMLInputElement>(null)

  // Focus after the dropdown menu has finished closing; autoFocus loses that race.
  useEffect(() => {
    const t = setTimeout(() => ref.current?.select())
    return () => clearTimeout(t)
  }, [])

  return (
    <Input
      ref={ref}
      value={value}
      maxLength={200}
      onChange={(e) => setValue(e.target.value)}
      onBlur={() => onDone(value.trim() || null)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') onDone(value.trim() || null)
        if (e.key === 'Escape') onDone(null)
      }}
    />
  )
}

/** The chat's agent and model by name, e.g. "OpenCode" "DeepSeek V4.1 Flash". */
function AgentBadges({ agents, chat }: { agents: Agent[]; chat: ChatSummary }) {
  const agent = agents.find((a) => a.id === chat.harness)
  const model = agent?.models.find((m) => m.id === chat.model)
  // Drop the "(OpenRouter)" kind of suffix here; the full name is in the tooltip.
  const modelName = model?.label.replace(/\s*\(.*\)$/, '') ?? chat.model
  return (
    <>
      <Badge variant="outline">{agent?.label ?? chat.harness}</Badge>
      <Badge variant="outline" className="max-w-full" title={model?.label ?? chat.model}>
        <span className="truncate">{modelName}</span>
      </Badge>
    </>
  )
}
