import { Injectable } from '@nestjs/common';
import { HarnessAgent } from '@ai-sdk/harness/agent';
import { createClaudeCode } from '@ai-sdk/harness-claude-code';
import { createOpenCode } from '@ai-sdk/harness-opencode';
import { config } from '../config.js';
import { BRIDGE_PORT, SANDBOX_DESCRIPTION } from '../sandbox/opensandbox-session.js';
import { CATALOG, type HarnessId } from './catalog.js';

// Agents hold configuration only (no live state), so one per harness+model is shared by all chats.
const agents = new Map<string, HarnessAgent>();

// If the API goes away mid-turn and doesn't reconnect, the turn in the sandbox stops
// after this long instead of running (and spending) unattended.
const HOST_GONE_MS = 60_000;
const common = { port: BRIDGE_PORT, hostDisconnectTimeoutMs: HOST_GONE_MS };

const harnesses = {
  // Credentials: the adapter forwards ANTHROPIC_API_KEY from the API's environment to its bridge.
  'claude-code': () => createClaudeCode(common),
  // "anthropic/...": the adapter forwards ANTHROPIC_API_KEY, as above.
  // "openrouter/...": the adapter has no OpenRouter support, so OpenCode's own openrouter
  // provider gets the key through its config. `auth` is set to an empty environment so the
  // Anthropic key isn't forwarded to sandboxes that don't use it.
  opencode: (model: string) =>
    model.startsWith('openrouter/')
      ? createOpenCode({
          ...common,
          auth: {},
          openCodeConfig: {
            // OpenCode names sessions with a "small" model; by default that's another (billed) model.
            small_model: model,
            provider: { openrouter: { options: { apiKey: config.OPENROUTER_API_KEY }, models: openRouterModels() } },
          },
        })
      : createOpenCode(common),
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

/** The agents as a provider, so tests can swap in a scripted fake (no model calls). */
@Injectable()
export class Agents {
  get(harness: HarnessId, model: string): Pick<HarnessAgent, 'createSession' | 'stream'> {
    return getAgent(harness, model);
  }
}
