import type { NetworkPolicy } from '@alibaba-group/opensandbox';

/**
 * The only places a sandbox may reach. Everything else is denied, so code the agent
 * runs can't send data anywhere else. Enforced by OpenSandbox's egress sidecar,
 * outside the sandbox container.
 */
export const ALLOWED_HOSTS = [
  // Model APIs
  'api.anthropic.com',
  'openrouter.ai',
  'models.dev', // OpenCode's model catalog
  // Packages
  'registry.npmjs.org',
  'pypi.org',
  'files.pythonhosted.org',
  // Git
  'github.com',
  '*.github.com',
  '*.githubusercontent.com',
];

export const SANDBOX_NETWORK_POLICY: NetworkPolicy = {
  defaultAction: 'deny',
  egress: ALLOWED_HOSTS.map((target) => ({ action: 'allow' as const, target })),
};
