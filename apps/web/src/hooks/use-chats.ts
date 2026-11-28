import { useCallback, useEffect, useState } from 'react'
import { api, type ChatSummary } from '@/lib/api'

// Chat list for the sidebar, with the mutations it needs.
export function useChats() {
  const [chats, setChats] = useState<ChatSummary[]>([])

  const refresh = useCallback(async () => setChats(await api.listChats()), [])

  useEffect(() => {
    void refresh()
  }, [refresh])

  return {
    chats,
    refresh,
    async create(harness: string, model: string) {
      const chat = await api.createChat({ harness, model })
      await refresh()
      return chat
    },
    async rename(id: string, title: string) {
      await api.renameChat(id, title)
      await refresh()
    },
    async remove(id: string) {
      await api.deleteChat(id)
      await refresh()
    },
  }
}
