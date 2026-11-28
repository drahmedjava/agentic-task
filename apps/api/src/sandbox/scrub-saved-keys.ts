import type { OpenSandboxSession } from './opensandbox-session.js';

/**
 * Before credential brokering, the harness saved each session's bridge start-up config,
 * with real keys in it, on the chat's home volume, which outlives the sandbox. A new
 * sandbox removes them. The API reads and rewrites the files through the files API, so
 * the keys never pass through a process inside the sandbox. A session whose saved config
 * was redacted can't be resumed: its next turn starts a fresh agent session.
 */
export async function scrubSavedKeys(sandbox: OpenSandboxSession, keys: string[]) {
  const secrets = keys.filter(Boolean);
  if (secrets.length === 0) return;
  const { stdout } = await sandbox.run({
    command: "find /home/node/.ai-sdk-harness -path '*/bridge/*.json' -size -4M 2>/dev/null || true",
  });
  for (const path of stdout.split('\n').filter(Boolean)) {
    const text = await sandbox.readTextFile({ path });
    if (!text || !secrets.some((key) => text.includes(key))) continue;
    await sandbox.writeTextFile({ path, content: secrets.reduce((t, key) => t.split(key).join('REDACTED'), text) });
  }
}
