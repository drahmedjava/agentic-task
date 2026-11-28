import { HarnessAgent } from '@ai-sdk/harness/agent';
import { createClaudeCode } from '@ai-sdk/harness-claude-code';
import { createOpenCode } from '@ai-sdk/harness-opencode';
import { BRIDGE_PORT, SANDBOX_DESCRIPTION } from '../sandbox/opensandbox-session.js';
import type { HarnessId } from './catalog.js';

// Agents hold configuration only (no live state), so one per harness+model is shared by all chats.
const agents = new Map<string, HarnessAgent>();

const harnesses = {
  // Credentials: the adapter forwards ANTHROPIC_API_KEY from the API's environment to its bridge.
  'claude-code': () => createClaudeCode({ port: BRIDGE_PORT }),
  // Forwards the key of the model's provider (ANTHROPIC_API_KEY for "anthropic/...").
  opencode: () => createOpenCode({ port: BRIDGE_PORT }),
} satisfies Record<HarnessId, () => unknown>;

export function getAgent(harness: HarnessId, model: string): HarnessAgent {
  const key = `${harness}:${model}`;
  let agent = agents.get(key);
  if (!agent) {
    agent = new HarnessAgent({
      harness: harnesses[harness](),
      model,
      instructions: SANDBOX_DESCRIPTION,
      // One sandbox per chat, so the agent works in /workspace itself, not a per-session subfolder.
      sandboxConfig: { workDir: '.' },
    });
    agents.set(key, agent);
  }
  return agent;
}
