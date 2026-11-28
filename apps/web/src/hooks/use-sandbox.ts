import { useEffect, useState } from 'react'
import { api, type SandboxState } from '@/lib/api'

// Starts the chat's sandbox when the chat is opened, then polls its status:
// quickly while starting, slowly afterwards so a sandbox that dies shows up as an error.
export function useSandbox(chatId: string | null, onChange?: (state: SandboxState) => void) {
  const [state, setState] = useState<SandboxState | null>(null)
  // Bumped by restart() to re-run the start-and-poll effect below.
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    if (!chatId) return
    let cancelled = false
    let timer: ReturnType<typeof setTimeout>
    let last: string | null = null

    const apply = (next: SandboxState) => {
      if (cancelled) return
      setState(next)
      if (next.status !== last) onChange?.(next)
      last = next.status
      timer = setTimeout(poll, next.status === 'starting' ? 500 : 5000)
    }
    const poll = () => api.sandbox(chatId).then(apply, () => (timer = setTimeout(poll, 5000)))

    setState(null)
    api.startSandbox(chatId).then(apply, poll)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
    // onChange is a notification only; re-running on its identity would restart the sandbox.
  }, [chatId, attempt])

  const restart = () => setAttempt((n) => n + 1)

  return { state, restart }
}
