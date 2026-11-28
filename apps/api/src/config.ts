import { z } from 'zod';

// All configuration comes from the environment (.env at the repo root).
// Validated once at startup so a missing value fails fast with a clear message.
const schema = z.object({
  DATABASE_URL: z.string().url(),
  REDIS_URL: z.string().url(),
  OPENSANDBOX_DOMAIN: z.string().min(1),
  OPENSANDBOX_API_KEY: z.string().min(1),
  // Built by `pnpm sandbox:image` and pushed by `pnpm sandbox:push` (scripts/sandbox-image.sh):
  // bump the tag in both places together. Override only to use another image.
  SANDBOX_IMAGE: z.string().default('drahmedjava/agent-workspace-sandbox:3'),
  ANTHROPIC_API_KEY: z.string().default(''),
  OPENROUTER_API_KEY: z.string().default(''),
  API_PORT: z.coerce.number().default(3000),
});

export type Config = z.infer<typeof schema>;

export function loadConfig(): Config {
  const result = schema.safeParse(process.env);
  if (!result.success) {
    throw new Error(`Invalid environment:\n${z.prettifyError(result.error)}`);
  }
  return result.data;
}

export const config = loadConfig();
