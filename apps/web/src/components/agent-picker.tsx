import {
  PromptInputSelect,
  PromptInputSelectContent,
  PromptInputSelectItem,
  PromptInputSelectTrigger,
  PromptInputSelectValue,
} from '@/components/ai-elements/prompt-input'
import type { Agent } from '@/lib/api'

type Props = {
  agents: Agent[]
  harness: string
  model: string
  /** Once the chat has messages its agent and model are fixed (shown, not changeable). */
  locked: boolean
  onChange: (harness: string, model: string) => void
}

/** The agent (harness) and model pickers in the composer. */
export function AgentPicker({ agents, harness, model, locked, onChange }: Props) {
  const agent = agents.find((a) => a.id === harness)
  const title = locked ? 'Fixed once the chat has messages' : undefined
  // Radix renders a hidden native <select> for forms. The composer clears its form after
  // sending (form.reset()), which would snap these back to their first option and save
  // that. Tying them to a form id that doesn't exist keeps them out of that reset.
  const form = 'agent-picker'
  return (
    <>
      <PromptInputSelect
        form={form}
        value={harness}
        disabled={locked}
        // Another agent starts on its first model.
        onValueChange={(id) => onChange(id, agents.find((a) => a.id === id)!.models[0].id)}
      >
        <PromptInputSelectTrigger aria-label="Agent" title={title}>
          <PromptInputSelectValue />
        </PromptInputSelectTrigger>
        <PromptInputSelectContent>
          {agents.map((a) => (
            <PromptInputSelectItem key={a.id} value={a.id}>
              {a.label}
            </PromptInputSelectItem>
          ))}
        </PromptInputSelectContent>
      </PromptInputSelect>

      <PromptInputSelect form={form} value={model} disabled={locked} onValueChange={(id) => onChange(harness, id)}>
        <PromptInputSelectTrigger aria-label="Model" title={title}>
          <PromptInputSelectValue />
        </PromptInputSelectTrigger>
        <PromptInputSelectContent>
          {agent?.models.map((m) => (
            <PromptInputSelectItem key={m.id} value={m.id}>
              {m.label}
            </PromptInputSelectItem>
          ))}
        </PromptInputSelectContent>
      </PromptInputSelect>
    </>
  )
}
