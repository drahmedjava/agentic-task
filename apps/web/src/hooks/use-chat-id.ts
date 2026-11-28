import { useEffect, useState } from 'react'

// The open chat lives in the URL hash (#<chatId>) so a reload reopens it.
const read = () => window.location.hash.slice(1) || null

export function useChatId() {
  const [chatId, setChatId] = useState(read)

  useEffect(() => {
    const onChange = () => setChatId(read())
    window.addEventListener('hashchange', onChange)
    return () => window.removeEventListener('hashchange', onChange)
  }, [])

  const open = (id: string | null) => {
    window.location.hash = id ?? ''
  }
  return [chatId, open] as const
}
