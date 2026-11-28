import { useEffect, useMemo, useState } from 'react'
import { RefreshCw } from 'lucide-react'
import { bundledLanguages, type BundledLanguage } from 'shiki'
import { CodeBlock } from '@/components/ai-elements/code-block'
import { FileTree, FileTreeFile, FileTreeFolder } from '@/components/ai-elements/file-tree'
import { Button } from '@/components/ui/button'
import { api, type FileContent, type WorkspaceEntry } from '@/lib/api'

type Props = {
  chatId: string
  ready: boolean // the sandbox is running; nothing to show before that
  refreshKey: number // bumped when a turn ends, since the agent may have changed files
}

// The Files tab: the sandbox's /workspace as a tree, and the selected file read-only.
export function WorkspaceFiles({ chatId, ready, refreshKey }: Props) {
  const [entries, setEntries] = useState<WorkspaceEntry[] | null>(null)
  const [truncated, setTruncated] = useState(false)
  const [selected, setSelected] = useState<string | null>(null)
  const [file, setFile] = useState<FileContent | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [reload, setReload] = useState(0)
  const [expanded, setExpanded] = useState(new Set<string>())

  useEffect(() => {
    if (!ready) return
    let cancelled = false
    api.files(chatId).then(
      (res) => {
        if (cancelled) return
        setEntries(res.entries)
        setTruncated(res.truncated)
        setError(null)
      },
      () => !cancelled && setError('Could not list the files.'),
    )
    return () => {
      cancelled = true
    }
  }, [chatId, ready, refreshKey, reload])

  // Reload the open file too, as the agent may have rewritten it.
  useEffect(() => {
    if (!ready || !selected) return
    let cancelled = false
    setFile(null)
    api.fileContent(chatId, selected).then(
      (res) => !cancelled && setFile(res),
      () => !cancelled && setFile({ size: 0, content: null, reason: null }),
    )
    return () => {
      cancelled = true
    }
  }, [chatId, ready, selected, refreshKey, reload])

  const tree = useMemo(() => buildTree(entries ?? []), [entries])
  // A click on a folder's name toggles it, like its chevron; only files open in the viewer.
  const onSelect = (path: string) => {
    const entry = entries?.find((e) => e.path === path)
    if (entry?.type === 'file') return setSelected(path)
    const next = new Set(expanded)
    if (!next.delete(path)) next.add(path)
    setExpanded(next)
  }

  if (!ready) return <Empty>Waiting for the sandbox…</Empty>
  if (error)
    return (
      <Empty>
        {error}{' '}
        <Button variant="link" size="sm" className="h-auto p-0" onClick={() => setReload((n) => n + 1)}>
          Try again
        </Button>
      </Empty>
    )
  if (!entries) return <Empty>Loading…</Empty>

  return (
    <div className="grid min-h-0 flex-1 grid-cols-[minmax(160px,2fr)_5fr] gap-2">
      <div className="flex min-h-0 flex-col gap-1">
        <div className="flex min-h-0 flex-1 flex-col rounded-lg border bg-background">
          <div className="flex justify-end border-b p-1">
            <Button variant="ghost" size="icon-sm" aria-label="Refresh files" onClick={() => setReload((n) => n + 1)}>
              <RefreshCw />
            </Button>
          </div>
          {entries.length ? (
            <FileTree
              className="min-h-0 flex-1 overflow-auto rounded-none border-0"
              selectedPath={selected ?? undefined}
              onSelect={onSelect}
              expanded={expanded}
              onExpandedChange={setExpanded}
            >
              <TreeNodes nodes={tree} />
            </FileTree>
          ) : (
            <Empty>No files yet.</Empty>
          )}
        </div>
        {truncated && <p className="text-xs text-muted-foreground">Too many files; the list is cut short.</p>}
      </div>

      <div className="flex min-h-0 min-w-0 flex-col">
        <FileViewer
          path={selected}
          file={file}
          // The version makes the <img> load again when the agent may have redrawn it.
          imageUrl={selected ? `${api.fileRawUrl(chatId, selected)}&v=${refreshKey}-${reload}` : null}
        />
      </div>
    </div>
  )
}

type ViewerProps = { path: string | null; file: FileContent | null; imageUrl: string | null }

function FileViewer({ path, file, imageUrl }: ViewerProps) {
  if (!path)
    return (
      <div className="flex flex-1 items-center justify-center text-sm text-muted-foreground">Select a file to view it.</div>
    )
  if (!file) return <Empty>Loading…</Empty>
  if (file.reason === 'image' && imageUrl) return <ImageViewer key={imageUrl} path={path} url={imageUrl} size={file.size} />
  if (file.reason === 'binary') return <Empty>Binary file ({formatSize(file.size)}), not shown.</Empty>
  if (file.reason === 'too-large') return <Empty>Too large to show ({formatSize(file.size)}).</Empty>
  if (file.content === null) return <Empty>Could not read this file.</Empty>
  return (
    // Fill the column: the scrolling body grows, and the code's background reaches the bottom.
    <CodeBlock
      code={file.content.replace(/\n$/, '')}
      language={languageOf(path)}
      showLineNumbers
      className="flex min-h-0 flex-1 flex-col [&>div:last-child]:min-h-0 [&>div:last-child]:flex-1 [&_pre]:min-h-full"
    >
      <div className="border-b px-3 py-1.5 font-mono text-xs text-muted-foreground">{path}</div>
    </CodeBlock>
  )
}

function ImageViewer({ path, url, size }: { path: string; url: string; size: number }) {
  const [failed, setFailed] = useState(false)
  if (failed) return <Empty>Could not show this image ({formatSize(size)}).</Empty>
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-md border bg-background">
      <div className="border-b px-3 py-1.5 font-mono text-xs text-muted-foreground">{path}</div>
      {/* A checkerboard behind the image, so transparent parts read as transparent. */}
      <div className="flex min-h-0 flex-1 items-center justify-center overflow-auto bg-[repeating-conic-gradient(var(--muted)_0_25%,transparent_0_50%)] bg-[length:16px_16px] p-4">
        <img src={url} alt={path} className="max-h-full max-w-full object-contain" onError={() => setFailed(true)} />
      </div>
    </div>
  )
}

type Node = { name: string; path: string; children: Node[] | null } // null children: a file

function TreeNodes({ nodes }: { nodes: Node[] }) {
  return nodes.map((node) =>
    node.children ? (
      <FileTreeFolder key={node.path} path={node.path} name={node.name}>
        <TreeNodes nodes={node.children} />
      </FileTreeFolder>
    ) : (
      <FileTreeFile key={node.path} path={node.path} name={node.name} />
    ),
  )
}

/** Flat "a/b/c" paths to nested nodes, folders first, then by name. */
function buildTree(entries: WorkspaceEntry[]): Node[] {
  const root: Node = { name: '', path: '', children: [] }
  const folders = new Map<string, Node>([['', root]])
  // Parents sort before their children, so each parent exists when its child arrives.
  for (const entry of [...entries].sort((a, b) => a.path.localeCompare(b.path))) {
    const slash = entry.path.lastIndexOf('/')
    const parent = folders.get(entry.path.slice(0, Math.max(slash, 0))) ?? root
    const node: Node = { name: entry.path.slice(slash + 1), path: entry.path, children: entry.type === 'directory' ? [] : null }
    parent.children!.push(node)
    if (node.children) folders.set(entry.path, node)
  }
  const sort = (nodes: Node[]) => {
    nodes.sort((a, b) => Number(!a.children) - Number(!b.children) || a.name.localeCompare(b.name))
    nodes.forEach((n) => n.children && sort(n.children))
    return nodes
  }
  return sort(root.children!)
}

const SPECIAL_FILES: Record<string, string> = { dockerfile: 'docker', makefile: 'make' }

/** Shiki knows most languages by their file extension (ts, py, md, yml...). */
function languageOf(path: string): BundledLanguage {
  const name = path.split('/').pop()!.toLowerCase()
  const lang = SPECIAL_FILES[name] ?? name.split('.').pop()!
  return (lang in bundledLanguages ? lang : 'text') as BundledLanguage
}

function formatSize(bytes: number) {
  return bytes < 1024 * 1024 ? `${Math.ceil(bytes / 1024)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

function Empty({ children }: { children: React.ReactNode }) {
  return <div className="p-4 text-sm text-muted-foreground">{children}</div>
}
