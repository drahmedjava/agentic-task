import type { UIMessage } from 'ai'
import { isToolUIPart } from 'ai'
import { MessageResponse } from '@/components/ai-elements/message'
import { Reasoning, ReasoningContent, ReasoningTrigger } from '@/components/ai-elements/reasoning'
import { Tool, ToolContent, ToolHeader, ToolInput, ToolOutput } from '@/components/ai-elements/tool'
import { AgentQuestions, type QuestionsInput, type QuestionsOutput } from '@/components/agent-questions'

type Part = UIMessage['parts'][number]

type Props = {
  part: Part
  streaming: boolean
  /** Answers a question the agent is waiting on (undefined when it can't be answered now). */
  onAnswer?: (toolCallId: string, output: QuestionsOutput) => void
}

/** Renders one part of a message: text, reasoning, an agent question, or a collapsible tool call. */
export function MessagePart({ part, streaming, onAnswer }: Props) {
  if (part.type === 'text') return <MessageResponse>{part.text}</MessageResponse>

  if (part.type === 'reasoning') {
    return (
      <Reasoning isStreaming={streaming && part.state === 'streaming'}>
        <ReasoningTrigger />
        <ReasoningContent>{part.text}</ReasoningContent>
      </Reasoning>
    )
  }

  if (part.type === 'tool-askUserQuestions' && part.input) {
    const waiting = part.state === 'input-available' && onAnswer
    return (
      <AgentQuestions
        input={part.input as QuestionsInput}
        output={part.state === 'output-available' ? (part.output as QuestionsOutput) : undefined}
        onAnswer={waiting ? (output) => onAnswer(part.toolCallId, output) : undefined}
      />
    )
  }

  if (isToolUIPart(part)) {
    return (
      <Tool>
        {part.type === 'dynamic-tool' ? (
          <ToolHeader type={part.type} state={part.state} toolName={part.toolName} />
        ) : (
          <ToolHeader type={part.type} state={part.state} />
        )}
        <ToolContent>
          <ToolInput input={part.input} />
          <ToolOutput output={part.output} errorText={part.errorText} />
        </ToolContent>
      </Tool>
    )
  }

  return null // files are shown above the message; step markers, sources, data parts: nothing to show
}
