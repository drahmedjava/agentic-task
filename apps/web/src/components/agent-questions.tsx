import { useState } from 'react'
import { MessageCircleQuestion } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'

// Shapes of the harness's askUserQuestions tool (see @ai-sdk/harness).
type Question = {
  id: string
  question: string
  header?: string
  options?: { id: string; label: string; description?: string }[]
  allowMultiple?: boolean
  allowFreeForm?: boolean | { secret: boolean }
}
export type QuestionsInput = { questions: Question[]; allowPartialAnswers: boolean }
type Answer = { optionIds: string[]; freeform?: string }
export type QuestionsOutput =
  | { action: 'answered' | 'partially-answered'; answers: Record<string, Answer> }
  | { action: 'declined' | 'cancelled' }

type Props = {
  input: QuestionsInput
  output?: QuestionsOutput
  /** Present while the question is waiting for an answer. */
  onAnswer?: (output: QuestionsOutput) => void
}

/** The agent's question, answered inline; the turn continues with the answer. */
export function AgentQuestions({ input, output, onAnswer }: Props) {
  const [answers, setAnswers] = useState<Record<string, Answer>>({})
  const pending = !!onAnswer

  const isAnswered = (q: Question) => !!answers[q.id]?.optionIds.length || !!answers[q.id]?.freeform?.trim()
  const complete = input.questions.every(isAnswered)
  const canSubmit = complete || (input.allowPartialAnswers && input.questions.some(isAnswered))

  const pick = (q: Question, optionId: string) =>
    setAnswers((all) => {
      const current = all[q.id]?.optionIds ?? []
      const optionIds = q.allowMultiple
        ? current.includes(optionId)
          ? current.filter((id) => id !== optionId)
          : [...current, optionId]
        : [optionId]
      // A free-form answer replaces the options for Claude Code, so choosing an option clears it.
      return { ...all, [q.id]: { optionIds } }
    })
  const type = (q: Question, freeform: string) => setAnswers((all) => ({ ...all, [q.id]: { optionIds: [], freeform } }))

  const submit = () => {
    const given = Object.fromEntries(Object.entries(answers).filter(([, a]) => a.optionIds.length || a.freeform?.trim()))
    onAnswer?.({ action: complete ? 'answered' : 'partially-answered', answers: given })
  }

  return (
    <div className={cn('flex flex-col gap-3 rounded-lg border p-3', pending && 'border-primary/40 bg-primary/5')}>
      <p className="flex items-center gap-1.5 text-sm font-medium">
        <MessageCircleQuestion className="size-4 text-primary" /> Agent asks
      </p>

      {input.questions.map((q) => (
        <div key={q.id} className="flex flex-col gap-2">
          <p className="text-sm">
            {q.header && <Badge variant="secondary" className="mr-1.5">{q.header}</Badge>}
            {q.question}
          </p>
          {pending ? (
            <>
              <div className="flex flex-wrap gap-1.5">
                {q.options?.map((o) => (
                  <Button
                    key={o.id}
                    size="sm"
                    variant={answers[q.id]?.optionIds.includes(o.id) ? 'default' : 'outline'}
                    aria-label={o.label}
                    title={o.description}
                    onClick={() => pick(q, o.id)}
                  >
                    {o.label}
                  </Button>
                ))}
              </div>
              {q.allowFreeForm && (
                <Input
                  placeholder={q.options?.length ? 'Other…' : 'Your answer…'}
                  type={typeof q.allowFreeForm === 'object' && q.allowFreeForm.secret ? 'password' : 'text'}
                  value={answers[q.id]?.freeform ?? ''}
                  onChange={(e) => type(q, e.target.value)}
                />
              )}
            </>
          ) : (
            <p className="text-sm text-muted-foreground">{describe(q, output)}</p>
          )}
        </div>
      ))}

      {pending && (
        <div className="flex justify-end gap-2">
          <Button size="sm" variant="ghost" onClick={() => onAnswer({ action: 'declined' })}>
            Skip
          </Button>
          <Button size="sm" disabled={!canSubmit} onClick={submit}>
            Answer
          </Button>
        </div>
      )}
    </div>
  )
}

/** Read-only summary of what the user answered. */
function describe(q: Question, output?: QuestionsOutput) {
  if (!output) return 'Not answered'
  if (!('answers' in output)) return 'Skipped'
  const answer = output.answers[q.id]
  if (!answer) return 'Not answered'
  if (answer.freeform) return `“${answer.freeform}”`
  return q.options?.filter((o) => answer.optionIds.includes(o.id)).map((o) => o.label).join(', ') || 'Not answered'
}
