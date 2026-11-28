import { PREVIEW_PORT } from './opensandbox-session.js';
import type { OpenSandboxSession } from './opensandbox-session.js';

/** The agent's recipe for starting the app's dev server, kept in /workspace. */
export const START_SCRIPT = 'start-server.sh';
export const DEV_SERVER_LOG = '/tmp/dev-server.log';

export type DevServerStart = 'started' | 'already-running' | 'no-script';

/**
 * Runs the workspace's start script, detached, so a new sandbox (or a crashed server)
 * gets the app back without asking the agent. Does nothing if something already answers
 * on the preview port. Returns at once; the server comes up in the background.
 */
export async function startDevServer(sandbox: OpenSandboxSession): Promise<DevServerStart> {
  const { exitCode } = await sandbox.run({
    command: [
      `[ -f ${START_SCRIPT} ] || exit 3`,
      `curl -s -o /dev/null --max-time 2 http://127.0.0.1:${PREVIEW_PORT} && exit 2`,
      `setsid nohup sh ${START_SCRIPT} > ${DEV_SERVER_LOG} 2>&1 < /dev/null &`,
    ].join('\n'),
  });
  if (exitCode === 3) return 'no-script';
  if (exitCode === 2) return 'already-running';
  if (exitCode !== 0) throw new Error(`${START_SCRIPT} could not be started (exit ${exitCode})`);
  return 'started';
}
