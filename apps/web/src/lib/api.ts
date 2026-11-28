import type { UIMessage } from 'ai'

// Thin typed wrappers around the NestJS REST API (proxied by Vite at /api).

export type SandboxStatus = 'starting' | 'ready' | 'error' | 'stopped'

export type ChatSummary = {
  id: string
  title: string
  harness: string
  model: string
  updatedAt: string
  sandboxStatus: SandboxStatus | null
  sandboxId: string | null
}

export type SandboxState = { status: SandboxStatus | null; error: string | null }

export type WorkspaceEntry = { path: string; type: 'file' | 'directory' }

export type FileContent = { size: number; content: string | null; reason: 'binary' | 'too-large' | 'image' | null }

export type Agent = { id: string; label: string; models: { id: string; label: string }[] }

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/api${path}`, {
    ...init,
    headers: { 'content-type': 'application/json', ...init?.headers },
  })
  if (!res.ok) throw new Error(`${init?.method ?? 'GET'} ${path} failed: ${res.status}`)
  return res.status === 204 ? (undefined as T) : res.json()
}

export const api = {
  agents: () => request<Agent[]>('/agents'),
  listChats: () => request<ChatSummary[]>('/chats'),
  stopTurn: (id: string) => request<void>(`/chats/${id}/stop`, { method: 'POST' }),
  messages: (id: string) => request<UIMessage[]>(`/chats/${id}/messages`),
  createChat: (body: { harness: string; model: string }) =>
    request<ChatSummary>('/chats', { method: 'POST', body: JSON.stringify(body) }),
  updateChat: (id: string, changes: { title?: string; harness?: string; model?: string }) =>
    request<ChatSummary>(`/chats/${id}`, { method: 'PATCH', body: JSON.stringify(changes) }),
  deleteChat: (id: string) => request<void>(`/chats/${id}`, { method: 'DELETE' }),
  sandbox: (id: string) => request<SandboxState>(`/chats/${id}/sandbox`),
  files: (id: string) => request<{ entries: WorkspaceEntry[]; truncated: boolean }>(`/chats/${id}/files`),
  fileContent: (id: string, path: string) =>
    request<FileContent>(`/chats/${id}/files/content?path=${encodeURIComponent(path)}`),
  /** For an <img>: the browser loads the bytes itself. */
  fileRawUrl: (id: string, path: string) => `/api/chats/${id}/files/raw?path=${encodeURIComponent(path)}`,
  startPreview: (id: string) =>
    request<{ result: 'started' | 'already-running' | 'no-script' }>(`/chats/${id}/preview/start`, { method: 'POST' }),
  preview: (id: string) => request<{ url: string; running: boolean }>(`/chats/${id}/preview`),
  startSandbox: (id: string) => request<SandboxState>(`/chats/${id}/sandbox`, { method: 'POST' }),
}
