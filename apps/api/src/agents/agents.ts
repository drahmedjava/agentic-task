import { HarnessAgent } from '@ai-sdk/harness/agent';
import { createClaudeCode } from '@ai-sdk/harness-claude-code';
import { createOpenCode } from '@ai-sdk/harness-opencode';
import { config } from '../config.js';
import { BRIDGE_PORT, SANDBOX_DESCRIPTION } from '../sandbox/opensandbox-session.js';
import { CATALOG, type HarnessId } from './catalog.js';

// Agents hold configuration only (no live state), so one per harness+model is shared by all chats.
const agents = new Map<string, HarnessAgent>();

const harnesses = {
  // Credentials: the adapter forwards ANTHROPIC_API_KEY from the API's environment to its bridge.
  'claude-code': () => createClaudeCode({ port: BRIDGE_PORT }),
  // "anthropic/...": the adapter forwards ANTHROPIC_API_KEY, as above.
  // "openrouter/...": the adapter has no OpenRouter support, so OpenCode's own openrouter
  // provider gets the key through its config. `auth` is set to an empty environment so the
  // Anthropic key isn't forwarded to sandboxes that don't use it.
  opencode: (model: string) =>
    model.startsWith('openrouter/')
      ? createOpenCode({
          port: BRIDGE_PORT,
          auth: {},
          openCodeConfig: {
            // OpenCode names sessions with a "small" model; by default that's another (billed) model.
            small_model: model,
            provider: { openrouter: { options: { apiKey: config.OPENROUTER_API_KEY }, models: openRouterModels() } },
          },
        })
      : createOpenCode({ port: BRIDGE_PORT }),
} satisfies Record<HarnessId, (model: string) => unknown>;

/** Declares our OpenRouter models to OpenCode: the newest ones aren't in its built-in list yet. */
function openRouterModels() {
  const models = CATALOG.opencode.models.filter((m) => m.id.startsWith('openrouter/'));
  return Object.fromEntries(models.map((m) => [m.id.slice('openrouter/'.length), { name: m.label }]));
}

export function getAgent(harness: HarnessId, model: string): HarnessAgent {
  const key = `${harness}:${model}`;
  let agent = agents.get(key);
  if (!agent) {
    agent = new HarnessAgent({
      harness: harnesses[harness](model),
      model,
      instructions: SANDBOX_DESCRIPTION,
      // One sandbox per chat, so the agent works in /workspace itself, not a per-session subfolder.
      sandboxConfig: { workDir: '.' },
    });
    agents.set(key, agent);
  }
  return agent;
}
