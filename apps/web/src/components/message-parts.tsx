import type { UIMessage } from 'ai'
import { isToolUIPart } from 'ai'
import { CircleStop } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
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
    const badge = part.state === 'output-error' ? cutOffBadge(part.errorText) : undefined
    return (
      <Tool>
        {part.type === 'dynamic-tool' ? (
          <ToolHeader type={part.type} state={part.state} toolName={part.toolName} badge={badge} />
        ) : (
          <ToolHeader type={part.type} state={part.state} badge={badge} />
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

/**
 * A tool call the server cut off (Stop, a dead sandbox, a restart) isn't the tool failing:
 * show a neutral badge instead of the red "Error". The texts come from the API's turn loop.
 */
function cutOffBadge(errorText: string | undefined) {
  const label = errorText === 'Stopped by the user' ? 'Stopped' : errorText?.startsWith('Interrupted') ? 'Interrupted' : null
  if (!label) return undefined
  return (
    <Badge className="gap-1.5 rounded-full text-xs" variant="secondary">
      <CircleStop className="size-4 text-muted-foreground" />
      {label}
    </Badge>
  )
}
