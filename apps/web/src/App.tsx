import { ChatSidebar } from '@/components/chat-sidebar'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useChatId } from '@/hooks/use-chat-id'
import { useChats } from '@/hooks/use-chats'
import { api } from '@/lib/api'

// Three panes, as in the wireframe: chats | conversation | workspace (preview + files).
export default function App() {
  const [chatId, openChat] = useChatId()
  const chats = useChats()
  const active = chats.chats.find((c) => c.id === chatId)

  async function newChat() {
    // Defaults to the first agent/model; the composer pickers change it before the first message.
    const [agent] = await api.agents()
    const chat = await chats.create(agent.id, agent.models[0])
    openChat(chat.id)
  }

  async function deleteChat(id: string) {
    await chats.remove(id)
    if (id === chatId) openChat(null)
  }

  return (
    <div className="grid h-screen grid-cols-[260px_minmax(0,1fr)_minmax(0,1fr)] bg-background text-foreground">
      <ChatSidebar
        chats={chats.chats}
        activeId={chatId}
        onNew={newChat}
        onOpen={openChat}
        onRename={chats.rename}
        onDelete={deleteChat}
      />

      <main className="flex min-w-0 flex-col">
        <div className="flex flex-1 items-center justify-center text-sm text-muted-foreground">
          {active ? active.title : 'Create a chat to start.'}
        </div>
      </main>

      <section className="flex min-w-0 flex-col border-l p-3">
        <Tabs defaultValue="preview" className="flex-1">
          <TabsList>
            <TabsTrigger value="preview">Preview</TabsTrigger>
            <TabsTrigger value="files">Files</TabsTrigger>
          </TabsList>
          <TabsContent value="preview" className="text-sm text-muted-foreground">
            Your app, live.
          </TabsContent>
          <TabsContent value="files" className="text-sm text-muted-foreground">
            Sandbox files.
          </TabsContent>
        </Tabs>
      </section>
    </div>
  )
}
