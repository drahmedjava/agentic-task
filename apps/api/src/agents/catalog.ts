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
    models: [
      { id: 'anthropic/claude-sonnet-5-5', label: 'Sonnet 5.5 (Anthropic)' },
      { id: 'anthropic/claude-opus-5-5', label: 'Opus 5.5 (Anthropic)' },
      { id: 'anthropic/claude-haiku-5-5', label: 'Haiku 5.5 (Anthropic)' },
      // Through OpenRouter (OPENROUTER_API_KEY). Ids as listed at openrouter.ai/models.
      { id: 'openrouter/openai/gpt-6.2-sol', label: 'GPT-6.2 Sol (OpenRouter)' },
      { id: 'openrouter/google/gemini-4-carbon', label: 'Gemini 4 Carbon (OpenRouter)' },
      { id: 'openrouter/deepseek/deepseek-v4.1-flash', label: 'DeepSeek V4.1 Flash (OpenRouter)' },
    ],
  },
  // Pi runs its agent loop in the API process and uses the sandbox only for files and
  // shell, so model calls (and keys) never touch the sandbox. Model ids: "<provider>/<model>".
  pi: {
    label: 'Pi',
    models: [
      { id: 'anthropic/claude-sonnet-5-5', label: 'Sonnet 5.5' },
      { id: 'anthropic/claude-opus-5-5', label: 'Opus 5.5' },
      { id: 'anthropic/claude-haiku-5-5', label: 'Haiku 5.5' },
      // Pi's built-in openrouter provider (OPENROUTER_API_KEY, read in the API process).
      { id: 'openrouter/openai/gpt-6.2-sol', label: 'GPT-6.2 Sol (OpenRouter)' },
      { id: 'openrouter/google/gemini-4-carbon', label: 'Gemini 4 Carbon (OpenRouter)' },
      { id: 'openrouter/deepseek/deepseek-v4.1-flash', label: 'DeepSeek V4.1 Flash (OpenRouter)' },
    ],
  },
} as const satisfies Record<string, { label: string; models: readonly { id: string; label: string }[] }>;

export type HarnessId = keyof typeof CATALOG;

/** The API key a model needs: OpenRouter models use OpenRouter's, everything else Anthropic's. */
export function requiredKey(model: string) {
  return model.startsWith('openrouter/') ? 'OPENROUTER_API_KEY' : 'ANTHROPIC_API_KEY';
}

export function isSupported(harness: string, model: string): harness is HarnessId {
  const entry = CATALOG[harness as HarnessId];
  return !!entry && entry.models.some((m) => m.id === model);
}
