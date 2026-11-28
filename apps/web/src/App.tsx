import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'

// Three panes, as in the wireframe: chats | conversation | workspace (preview + files).
export default function App() {
  return (
    <div className="grid h-screen grid-cols-[260px_minmax(0,1fr)_minmax(0,1fr)] bg-background text-foreground">
      <aside className="border-r bg-sidebar p-3">
        <p className="text-sm text-muted-foreground">Chats</p>
      </aside>

      <main className="flex min-w-0 flex-col">
        <div className="flex flex-1 items-center justify-center text-sm text-muted-foreground">
          Create a chat to start.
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
