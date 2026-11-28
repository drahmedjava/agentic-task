// Which agents (harnesses) and models a user can pick. The composer reads this
// list from GET /api/agents; chat creation validates against it.
export const CATALOG = {
  'claude-code': { label: 'Claude Code', models: ['claude-sonnet-5-5'] },
} as const satisfies Record<string, { label: string; models: readonly string[] }>;

export type HarnessId = keyof typeof CATALOG;

export function isSupported(harness: string, model: string): harness is HarnessId {
  const entry = CATALOG[harness as HarnessId];
  return !!entry && (entry.models as readonly string[]).includes(model);
}
