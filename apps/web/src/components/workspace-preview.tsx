import { useEffect, useState } from 'react'
import { ExternalLink, RotateCw } from 'lucide-react'
import {
  WebPreview,
  WebPreviewBody,
  WebPreviewNavigation,
  WebPreviewNavigationButton,
  WebPreviewUrl,
} from '@/components/ai-elements/web-preview'
import { api } from '@/lib/api'

type Props = {
  chatId: string
  ready: boolean // the sandbox is running
  refreshKey: number // bumped when a turn ends: the agent may have just started the server
}

type Preview = { url: string; running: boolean }

// The Preview tab: the app's dev server (:8080 in the sandbox) in an iframe. Changes show
// up live through the dev server's own hot reload; until it answers, we check every 3 s.
export function WorkspacePreview({ chatId, ready, refreshKey }: Props) {
  const [preview, setPreview] = useState<Preview | null>(null)
  // Bumped by the reload button: re-checks the server and remounts the iframe.
  const [reload, setReload] = useState(0)

  useEffect(() => {
    if (!ready) return
    let cancelled = false
    let timer: ReturnType<typeof setTimeout>
    const check = () =>
      api.preview(chatId).then(
        (next) => {
          if (cancelled) return
          setPreview(next)
          if (!next.running) timer = setTimeout(check, 3000)
        },
        () => !cancelled && (timer = setTimeout(check, 3000)),
      )
    void check()
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [chatId, ready, refreshKey, reload])

  if (!ready) return <Empty>Waiting for the sandbox…</Empty>
  if (!preview) return <Empty>Loading…</Empty>
  if (!preview.running)
    return (
      <Empty>
        Nothing is running on port 8080 yet. Ask the agent to build an app and start its dev server; it shows
        up here.
      </Empty>
    )

  return (
    <WebPreview key={`${preview.url}-${reload}`} defaultUrl={preview.url} className="min-h-0 flex-1">
      <WebPreviewNavigation>
        <WebPreviewNavigationButton tooltip="Reload" onClick={() => setReload((n) => n + 1)}>
          <RotateCw className="size-4" />
        </WebPreviewNavigationButton>
        <WebPreviewUrl aria-label="Preview URL" />
        <WebPreviewNavigationButton tooltip="Open in a new tab" onClick={() => window.open(preview.url, '_blank')}>
          <ExternalLink className="size-4" />
        </WebPreviewNavigationButton>
      </WebPreviewNavigation>
      <WebPreviewBody />
    </WebPreview>
  )
}

function Empty({ children }: { children: React.ReactNode }) {
  return <div className="p-4 text-sm text-muted-foreground">{children}</div>
}
