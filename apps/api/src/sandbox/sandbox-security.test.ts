import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createOpenSandbox, type OpenSandboxSession } from './opensandbox-session.js';

// The "keys never enter the sandbox" goal, against the real OpenSandbox server (no model
// calls). Needs internet access for the allowlist check.
describe('sandbox security', () => {
  let sb: OpenSandboxSession;

  beforeAll(async () => {
    sb = await createOpenSandbox({ metadata: { app: 'agent-workspace-test' } });
  }, 120_000);
  afterAll(async () => {
    await sb?.destroy();
  });

  it('denies outbound traffic except to the allowlist', async () => {
    const status = (url: string) =>
      sb.run({ command: `curl -s -o /dev/null --max-time 8 -w '%{http_code}' ${url} || echo blocked` });
    expect((await status('https://example.com')).stdout).toContain('blocked');
    expect((await status('https://9.9.9.9')).stdout).toContain('blocked'); // by IP, no DNS involved
    expect((await status('https://registry.npmjs.org/left-pad')).stdout).toBe('200');
  });

  it('keeps a brokered credential out of the sandbox', async () => {
    const secret = `sk-test-${randomBytes(16).toString('hex')}`;
    const placeholder = `aisdkhc_${randomBytes(16).toString('hex')}`;
    // What a harness does: the sandbox gets the placeholder, we get the real value.
    await sb.addRequestTransformations([
      {
        match: { host: 'api.anthropic.com', headers: [{ key: { exact: 'x-api-key' }, value: { exact: placeholder } }] },
        transform: { headers: { 'x-api-key': secret } },
      },
    ]);

    // The vault (in the egress sidecar, outside the sandbox) holds it...
    expect(await sb.sandbox.credentialVault.listCredentials()).toHaveLength(1);
    // ...and nothing inside the sandbox does: no process environment, no file. The scan gets
    // the secret in two halves, so its own command (which may be logged) never contains it.
    const half = secret.length / 2;
    const scan = await sb.run({
      command: `S="$A$B"; grep -rlaF "$S" / --exclude-dir=proc --exclude-dir=sys --exclude-dir=dev 2>/dev/null | wc -l;
        cat /proc/[0-9]*/environ 2>/dev/null | grep -caF "$S" || true`,
      env: { A: secret.slice(0, half), B: secret.slice(half) },
    });
    expect(scan.stdout.split('\n').map((n) => n.trim()).filter(Boolean)).toEqual(['0', '0']);
  }, 120_000);

  it("replaces the previous agent's key rule when the chat switches agent", async () => {
    // Two agents, one host: each harness session brings its own placeholder.
    const rule = (placeholder: string) => ({
      match: { host: 'api.anthropic.com', headers: [{ key: { exact: 'x-api-key' }, value: { exact: placeholder } }] },
      transform: { headers: { 'x-api-key': 'sk-test-value' } },
    });
    await sb.addRequestTransformations([rule('aisdkhc_first')]);
    await sb.addRequestTransformations([rule('aisdkhc_second')]); // the vault rejected this before
    await sb.addRequestTransformations([rule('aisdkhc_second')]); // the same rule again: no change
    const bindings = await sb.sandbox.credentialVault.listBindings();
    expect(bindings.filter((b) => b.match?.hosts?.includes('api.anthropic.com'))).toHaveLength(1);
  }, 60_000);
});
