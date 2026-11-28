import { createHash } from 'node:crypto';
import type { HarnessV1RequestTransformation } from '@ai-sdk/harness';
import type { Credential, CredentialBinding, Sandbox } from '@alibaba-group/opensandbox';

/**
 * Credential brokering: the harness gives the sandbox only placeholder keys, plus rules
 * ("requests to this host whose header is this placeholder get this real value"). We
 * store the real values in OpenSandbox's Credential Vault, which lives in the egress
 * sidecar, outside the sandbox container. Its proxy swaps the placeholder for the real
 * value as a request leaves, so nothing inside the sandbox ever holds a real key.
 */
export function toVaultEntries(rules: ReadonlyArray<HarnessV1RequestTransformation>) {
  const credentials: Credential[] = [];
  const bindings: CredentialBinding[] = [];
  for (const rule of rules) {
    for (const [header, realValue] of Object.entries(rule.transform.headers)) {
      // The header the rule matches on carries the placeholder the sandbox was given.
      const placeholder = rule.match.headers?.find((h) => h.key && 'exact' in h.key && sameHeader(h.key.exact, header))
        ?.value;
      if (!placeholder || !('exact' in placeholder)) {
        throw new Error(`Unsupported credential rule for ${rule.match.host}: needs an exact placeholder on "${header}"`);
      }
      // Stable names, so installing the same rule twice (e.g. a resumed session) is a no-op.
      const name = `h${hash(`${rule.match.host}|${header}|${placeholder.exact}`)}`;
      credentials.push({ name, source: { type: 'inline', value: realValue } });
      bindings.push({
        name,
        match: { hosts: [rule.match.host] },
        auth: { type: 'passthrough', substitutions: [{ credential: name, placeholder: placeholder.exact, in: ['header'] }] },
      });
    }
  }
  return { credentials, bindings };
}

/** Adds the rules' credentials to the sandbox's vault (creating it on first use). */
export async function addToVault(sandbox: Sandbox, rules: ReadonlyArray<HarnessV1RequestTransformation>) {
  const { credentials, bindings } = toVaultEntries(rules);
  if (credentials.length === 0) return;
  const vault = sandbox.credentialVault;
  const existing = await vault.listCredentials().catch(() => null); // null: no vault yet
  if (existing === null) {
    await vault.create({ credentials, bindings });
    return;
  }
  const known = new Set(existing.map((c) => c.name));
  const fresh = (entry: { name: string }) => !known.has(entry.name);
  if (!credentials.some(fresh)) return;
  await vault.patch({
    credentials: { add: credentials.filter(fresh) },
    bindings: { add: bindings.filter(fresh) },
  });
}

const sameHeader = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
const hash = (value: string) => createHash('sha256').update(value).digest('hex').slice(0, 16);
