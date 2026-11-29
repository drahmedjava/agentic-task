import { useEffect, useState } from 'react'
import { ChatSidebar } from '@/components/chat-sidebar'
import { ChatView } from '@/components/chat-view'
import { SandboxBadge } from '@/components/sandbox-badge'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { dollars } from '@/components/reply-usage'
import { WorkspacePreview } from '@/components/workspace-preview'
import { WorkspaceFiles } from '@/components/workspace-files'
import { useChatId } from '@/hooks/use-chat-id'
import { useChats } from '@/hooks/use-chats'
import { useSandbox } from '@/hooks/use-sandbox'
import { api, type Agent } from '@/lib/api'
import { cn } from '@/lib/utils'

// Three panes, as in the wireframe: chats | conversation | workspace (preview + files).
export default function App() {
  const [chatId, openChat] = useChatId()
  const chats = useChats()
  const active = chats.chats.find((c) => c.id === chatId)
  // Status changes also refresh the sidebar, which shows each chat's sandbox state.
  const sandbox = useSandbox(active?.id ?? null, () => void chats.refresh())
  // Bumped when a turn ends, so the Files tab reloads what the agent may have changed.
  const [turnsEnded, setTurnsEnded] = useState(0)
  const [chatCost, setChatCost] = useState(0)
  const [agents, setAgents] = useState<Agent[]>([])
  useEffect(() => void api.agents().then(setAgents), [])
  const ready = sandbox.state?.status === 'ready'

  async function newChat() {
    // Defaults to the first agent/model; the composer pickers change it before the first message.
    const [agent] = agents.length ? agents : await api.agents()
    const chat = await chats.create(agent.id, agent.models[0].id)
    openChat(chat.id)
  }

  async function deleteChat(id: string) {
    await chats.remove(id)
    if (id === chatId) openChat(null)
  }

  return (
    <div
      className={cn(
        'grid h-screen bg-background text-foreground',
        // The workspace pane only exists for an open chat.
        active ? 'grid-cols-[260px_minmax(0,1fr)_minmax(0,1fr)]' : 'grid-cols-[260px_minmax(0,1fr)]',
      )}
    >
      <ChatSidebar
        chats={chats.chats}
        agents={agents}
        activeId={chatId}
        onNew={newChat}
        onOpen={openChat}
        onRename={(id, title) => chats.update(id, { title })}
        onDelete={deleteChat}
      />

      <main className="flex min-h-0 min-w-0 flex-col">
        {active ? (
          <>
            <header className="flex items-center justify-between gap-2 border-b px-4 py-2">
              <h1 className="truncate text-sm font-medium">{active.title}</h1>
              <div className="flex items-center gap-3">
                {chatCost > 0 && (
                  <span className="text-xs text-muted-foreground tabular-nums" title="Running total for this chat">
                    {dollars(chatCost)} this chat
                  </span>
                )}
                <SandboxBadge state={sandbox.state} onRestart={sandbox.restart} />
              </div>
            </header>
            <ChatView
              chat={active}
              agents={agents}
              onAgentChange={(harness, model) => chats.update(active.id, { harness, model })}
              onCostChange={setChatCost}
              onTurnEnd={() => {
                void chats.refresh()
                setTurnsEnded((n) => n + 1)
              }}
            />
          </>
        ) : (
          <div className="flex flex-1 items-center justify-center text-sm text-muted-foreground">
            {chats.chats.length ? 'Select a chat or create a new one.' : 'Create a chat to start.'}
          </div>
        )}
      </main>

      {active && (
        <section className="flex min-h-0 min-w-0 flex-col border-l p-3">
          <Tabs defaultValue="preview" className="min-h-0 flex-1">
            <TabsList>
              <TabsTrigger value="preview">Preview</TabsTrigger>
              <TabsTrigger value="files">Files</TabsTrigger>
            </TabsList>
            <TabsContent value="preview" forceMount className="flex min-h-0 flex-col data-[state=inactive]:hidden">
              <WorkspacePreview key={active.id} chatId={active.id} ready={ready} refreshKey={turnsEnded} />
            </TabsContent>
            <TabsContent value="files" forceMount className="flex min-h-0 flex-col data-[state=inactive]:hidden">
              <WorkspaceFiles key={active.id} chatId={active.id} ready={ready} refreshKey={turnsEnded} />
            </TabsContent>
          </Tabs>
        </section>
      )}
    </div>
  )
}
