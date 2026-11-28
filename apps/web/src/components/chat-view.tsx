import { useEffect, useState } from 'react'
import { useChat } from '@ai-sdk/react'
import { DefaultChatTransport, type UIMessage } from 'ai'
import { Conversation, ConversationContent, ConversationEmptyState, ConversationScrollButton } from '@/components/ai-elements/conversation'
import { Message, MessageContent } from '@/components/ai-elements/message'
import {
  PromptInput,
  PromptInputBody,
  PromptInputFooter,
  PromptInputSubmit,
  PromptInputTextarea,
  PromptInputTools,
} from '@/components/ai-elements/prompt-input'
import { MessagePart } from '@/components/message-parts'
import { api } from '@/lib/api'

/** Loads the chat's saved messages, then hands them to the live conversation. */
export function ChatView({ chatId, onTurnEnd }: { chatId: string; onTurnEnd: () => void }) {
  const [initial, setInitial] = useState<UIMessage[] | null>(null)

  useEffect(() => {
    let cancelled = false
    setInitial(null)
    api.getChat(chatId).then((chat) => !cancelled && setInitial(chat.messages))
    return () => {
      cancelled = true
    }
  }, [chatId])

  if (!initial) return <div className="flex-1" />
  // Keyed by chat: useChat only reads its initial messages on mount.
  return <LiveChat key={chatId} chatId={chatId} initial={initial} onTurnEnd={onTurnEnd} />
}

function LiveChat({ chatId, initial, onTurnEnd }: { chatId: string; initial: UIMessage[]; onTurnEnd: () => void }) {
  const { messages, sendMessage, status, error } = useChat({
    id: chatId,
    messages: initial,
    transport: new DefaultChatTransport({
      api: `/api/chats/${chatId}/messages`,
      // The server loads history from the database: send only the new message.
      prepareSendMessagesRequest: ({ messages }) => ({ body: { message: messages.at(-1) } }),
    }),
    onFinish: onTurnEnd,
  })
  const [text, setText] = useState('')
  const busy = status === 'submitted' || status === 'streaming'

  return (
    <>
      <Conversation className="min-h-0 flex-1">
        <ConversationContent>
          {messages.length === 0 && (
            <ConversationEmptyState title="What should we build?" description="Describe an app; the agent builds it in this chat's sandbox." />
          )}
          {messages.map((message, i) => (
            <Message key={message.id} from={message.role}>
              <MessageContent>
                {message.parts.map((part, j) => (
                  <MessagePart key={j} part={part} streaming={busy && i === messages.length - 1} />
                ))}
              </MessageContent>
            </Message>
          ))}
          {error && <p className="text-sm text-destructive">{error.message}</p>}
        </ConversationContent>
        <ConversationScrollButton />
      </Conversation>

      <div className="p-3">
        <PromptInput
          onSubmit={({ text }) => {
            if (!text.trim() || busy) return
            void sendMessage({ text })
            setText('')
          }}
        >
          <PromptInputBody>
            <PromptInputTextarea value={text} onChange={(e) => setText(e.target.value)} placeholder="Ask the agent…" />
          </PromptInputBody>
          <PromptInputFooter>
            <PromptInputTools />
            <PromptInputSubmit status={status} disabled={!text.trim() && !busy} />
          </PromptInputFooter>
        </PromptInput>
      </div>
    </>
  )
}
