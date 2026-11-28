import type { UIMessage } from 'ai'
import { isToolUIPart } from 'ai'
import { MessageResponse } from '@/components/ai-elements/message'
import { Reasoning, ReasoningContent, ReasoningTrigger } from '@/components/ai-elements/reasoning'
import { Tool, ToolContent, ToolHeader, ToolInput, ToolOutput } from '@/components/ai-elements/tool'

type Part = UIMessage['parts'][number]

/** Renders one part of a message: text, reasoning, or a collapsible tool call. */
export function MessagePart({ part, streaming }: { part: Part; streaming: boolean }) {
  if (part.type === 'text') return <MessageResponse>{part.text}</MessageResponse>

  if (part.type === 'reasoning') {
    return (
      <Reasoning isStreaming={streaming && part.state === 'streaming'}>
        <ReasoningTrigger />
        <ReasoningContent>{part.text}</ReasoningContent>
      </Reasoning>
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

  return null // step markers, sources, data parts: nothing to show
}
