import { useEffect, useRef, useState } from 'react'
import { useChat } from '@ai-sdk/react'
import { DefaultChatTransport, lastAssistantMessageIsCompleteWithToolCalls, type UIMessage } from 'ai'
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
import { AddAttachmentButton, ComposerAttachments, MAX_FILE_SIZE, MAX_FILES, MessageAttachments } from '@/components/message-attachments'
import { MessagePart } from '@/components/message-parts'
import { AgentPicker } from '@/components/agent-picker'
import { ReplyUsageBadge, usageOf } from '@/components/reply-usage'
import { WorkedFor, workedOf } from '@/components/worked-for'
import { SwitchDivider } from '@/components/switch-divider'
import { api, type Agent, type ChatSummary } from '@/lib/api'

/** Loads the chat's saved messages, then hands them to the live conversation. */
type ChatViewProps = {
  chat: ChatSummary
  agents: Agent[]
  onAgentChange: (harness: string, model: string) => Promise<void>
  onTurnEnd: () => void
  /** The chat's running cost, summed over its replies, for the header. */
  onCostChange: (dollars: number) => void
}

export function ChatView({ chat, ...props }: ChatViewProps) {
  const chatId = chat.id
  const [initial, setInitial] = useState<UIMessage[] | null>(null)

  useEffect(() => {
    let cancelled = false
    setInitial(null)
    api.messages(chatId).then((messages) => !cancelled && setInitial(messages))
    return () => {
      cancelled = true
    }
  }, [chatId])

  if (!initial) return <div className="flex-1" />
  // Keyed by chat: useChat only reads its initial messages on mount.
  return <LiveChat key={chatId} chat={chat} initial={initial} {...props} />
}

function LiveChat({ chat, initial, agents, onAgentChange, onTurnEnd, onCostChange }: ChatViewProps & { initial: UIMessage[] }) {
  const chatId = chat.id
  const { messages, setMessages, sendMessage, addToolOutput, status, error } = useChat({
    id: chatId,
    messages: initial,
    // On mount, pick up an answer that is still streaming (e.g. after a refresh).
    resume: true,
    transport: new DefaultChatTransport({
      api: `/api/chats/${chatId}/messages`,
      // The server loads history from the database: send only the new message.
      prepareSendMessagesRequest: ({ messages }) => ({ body: { message: messages.at(-1) } }),
      prepareReconnectToStreamRequest: () => ({ api: `/api/chats/${chatId}/stream` }),
    }),
    // Answering the agent's question sends the answered message back; the turn continues.
    sendAutomaticallyWhen: lastAssistantMessageIsCompleteWithToolCalls,
    onFinish: onTurnEnd,
    // A failed turn is saved by the server with its cut-off tool calls marked; show that.
    onError: () => void api.messages(chatId).then(setMessagesRef.current),
  })
  // setMessages comes from useChat itself, so its onError reaches it through a ref.
  const setMessagesRef = useRef<(messages: UIMessage[]) => void>(() => {})
  setMessagesRef.current = setMessages
  const [text, setText] = useState('')
  const chatCost = messages.reduce((sum, m) => sum + (usageOf(m)?.cost ?? 0), 0)
  useEffect(() => onCostChange(chatCost), [chatCost, onCostChange])
  const [attachError, setAttachError] = useState<string | null>(null)
  const busy = status === 'submitted' || status === 'streaming'
  // The paused turn must be continued by answering; a new message can't start another one.
  const questionPending = !busy && !!messages.at(-1)?.parts.some(
    (p) => p.type === 'tool-askUserQuestions' && p.state === 'input-available',
  )

  // Loaded mid-answer, but the answer finished before the resume request reached the
  // server: nothing to resume, and the answer is saved by now. Fetch it once.
  const refetched = useRef(initial.at(-1)?.role !== 'user')
  useEffect(() => {
    if (refetched.current || status !== 'ready' || messages.at(-1)?.role !== 'user') return
    const timer = setTimeout(() => {
      refetched.current = true // once: a failed turn has no answer to fetch
      void api.messages(chatId).then(setMessages)
    }, 500)
    return () => clearTimeout(timer)
  }, [status, messages, chatId, setMessages])

  return (
    <>
      <Conversation className="min-h-0 flex-1">
        <ConversationContent>
          {messages.length === 0 && (
            <ConversationEmptyState title="What should we build?" description="Describe an app; the agent builds it in this chat's sandbox." />
          )}
          {messages.map((message, i) =>
            message.role === 'system' ? (
              <SwitchDivider key={message.id} message={message} agents={agents} />
            ) : (
              <Message key={message.id} from={message.role}>
                <MessageContent>
                  <MessageAttachments message={message} />
                  {message.parts.map((part, j) => (
                    <MessagePart
                      key={j}
                      part={part}
                      streaming={busy && i === messages.length - 1}
                      onAnswer={
                        !busy && i === messages.length - 1
                          ? (toolCallId, output) => void addToolOutput({ tool: 'askUserQuestions', toolCallId, output })
                          : undefined
                      }
                    />
                  ))}
                  {message.role === 'assistant' && (workedOf(message) || usageOf(message)) && (
                    // As in the brief's wireframe: time worked on the left, tokens and cost on the right.
                    <div className="mt-1 flex items-center gap-6 border-t pt-2">
                      {workedOf(message) && <WorkedFor worked={workedOf(message)!} live={busy && i === messages.length - 1} />}
                      {usageOf(message) && <ReplyUsageBadge usage={usageOf(message)!} />}
                    </div>
                  )}
                </MessageContent>
              </Message>
            ),
          )}
          {error && <p className="text-sm text-destructive">{error.message}</p>}
        </ConversationContent>
        <ConversationScrollButton />
      </Conversation>

      <div className="p-3">
        <PromptInput
          multiple
          maxFiles={MAX_FILES}
          maxFileSize={MAX_FILE_SIZE}
          onError={(e) => setAttachError(e.message)}
          onSubmit={({ text, files }) => {
            if (!text.trim() || busy || questionPending) return
            void sendMessage({ text, files })
            setText('')
            setAttachError(null)
          }}
        >
          <ComposerAttachments />
          <PromptInputBody>
            <PromptInputTextarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              disabled={questionPending}
              placeholder={questionPending ? "Answer the agent's question above" : 'Ask the agent…'}
            />
          </PromptInputBody>
          <PromptInputFooter>
            <PromptInputTools>
              <AddAttachmentButton disabled={questionPending} />
              <AgentPicker
                agents={agents}
                harness={chat.harness}
                model={chat.model}
                locked={busy}
                onChange={async (harness, model) => {
                  await onAgentChange(harness, model)
                  // A switch mid-chat adds a divider message on the server.
                  if (messages.length) setMessages(await api.messages(chatId))
                }}
              />
              {attachError && <span className="text-xs text-destructive">{attachError}</span>}
            </PromptInputTools>
            {/* Stop asks the server to end the turn; the stream then finishes on its own,
                with the partial answer kept. (useChat's stop() would only disconnect.) */}
            <PromptInputSubmit status={status} onStop={() => void api.stopTurn(chatId)} disabled={questionPending || (!text.trim() && !busy)} />
          </PromptInputFooter>
        </PromptInput>
      </div>
    </>
  )
}
