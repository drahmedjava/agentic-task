// Which agents (harnesses) and models a user can pick. The composer reads this
// list from GET /api/agents; creating or changing a chat validates against it.
// Adding a model to a harness is one line here.
export const CATALOG = {
  'claude-code': {
    label: 'Claude Code',
    models: [
      { id: 'claude-sonnet-5-5', label: 'Sonnet 5.5' },
      { id: 'claude-opus-5-5', label: 'Opus 5.5' },
      { id: 'claude-haiku-5-5', label: 'Haiku 5.5' },
    ],
  },
  // OpenCode names models "<provider>/<model>"; the provider decides which key it uses.
  opencode: {
    label: 'OpenCode',
    models: [{ id: 'anthropic/claude-sonnet-5-5', label: 'Sonnet 5.5 (Anthropic)' }],
  },
} as const satisfies Record<string, { label: string; models: readonly { id: string; label: string }[] }>;

export type HarnessId = keyof typeof CATALOG;

export function isSupported(harness: string, model: string): harness is HarnessId {
  const entry = CATALOG[harness as HarnessId];
  return !!entry && entry.models.some((m) => m.id === model);
}
