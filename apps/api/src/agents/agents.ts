import { Injectable } from '@nestjs/common';
import type { HarnessV1RequestTransformation } from '@ai-sdk/harness';
import { HarnessAgent } from '@ai-sdk/harness/agent';
import { createClaudeCode } from '@ai-sdk/harness-claude-code';
import { createOpenCode } from '@ai-sdk/harness-opencode';
import { createPi } from '@ai-sdk/harness-pi';
import { config } from '../config.js';
import { BRIDGE_PORT, SANDBOX_DESCRIPTION } from '../sandbox/opensandbox-session.js';
import { CATALOG, type HarnessId } from './catalog.js';

// Agents hold configuration only (no live state), so one per harness+model is shared by all chats.
const agents = new Map<string, HarnessAgent>();

// If the API goes away mid-turn and doesn't reconnect, the turn in the sandbox stops
// after this long instead of running (and spending) unattended.
const HOST_GONE_MS = 60_000;
const common = { port: BRIDGE_PORT, hostDisconnectTimeoutMs: HOST_GONE_MS };

// Keys never enter the sandbox: the adapters hand the sandbox placeholders and give us the
// real keys for the Credential Vault (OpenSandboxSession.addRequestTransformations).
const harnesses = {
  'claude-code': () => createClaudeCode(common),
  // "anthropic/...": brokered by the adapter, as above.
  // "openrouter/...": the adapter has no OpenRouter support, so OpenCode's own openrouter
  // provider is configured with a placeholder key, and we broker the real one ourselves
  // (credentialRules below). `auth: {}` keeps the Anthropic key out of these sessions.
  opencode: (model: string) =>
    model.startsWith('openrouter/')
      ? createOpenCode({
          ...common,
          auth: {},
          openCodeConfig: {
            // OpenCode names sessions with a "small" model; by default that's another (billed) model.
            small_model: model,
            provider: { openrouter: { options: { apiKey: OPENROUTER_PLACEHOLDER }, models: openRouterModels() } },
          },
        })
      : createOpenCode(common),
  // In-process: no bridge, no port. Keys stay in the API process.
  pi: () => createPi(),
} satisfies Record<HarnessId, (model: string) => unknown>;

/** What OpenCode sends to OpenRouter instead of the key; swapped outside the sandbox. */
const OPENROUTER_PLACEHOLDER = 'aisdkhc_openrouter_brokered_outside_the_sandbox';

/**
 * Credential rules we add ourselves, for providers the harness adapters don't broker:
 * requests to openrouter.ai carrying the placeholder get the real key, outside the sandbox.
 */
export function credentialRules(harness: HarnessId, model: string): HarnessV1RequestTransformation[] {
  // Only OpenCode calls OpenRouter from inside the sandbox (Pi calls it from the API process).
  if (harness !== 'opencode' || !model.startsWith('openrouter/')) return [];
  return [
    {
      match: {
        host: 'openrouter.ai',
        headers: [{ key: { exact: 'authorization' }, value: { exact: `Bearer ${OPENROUTER_PLACEHOLDER}` } }],
      },
      transform: { headers: { authorization: `Bearer ${config.OPENROUTER_API_KEY}` } },
    },
  ];
}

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
