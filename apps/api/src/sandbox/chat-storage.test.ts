import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { afterAll, describe, expect, it } from 'vitest';
import { chatVolumeName, volumeChatStorage } from './chat-storage.js';
import { createOpenSandbox } from './opensandbox-session.js';

// Runs against the real OpenSandbox server from docker compose.
describe('volumeChatStorage', () => {
  const chatId = randomUUID();
  const create = () =>
    createOpenSandbox({ metadata: { app: 'agent-workspace-test' }, volumes: volumeChatStorage.volumes(chatId) });

  afterAll(() => {
    // OpenSandbox has no volume API; the test cleans up with the Docker CLI.
    for (const part of ['workspace', 'home'] as const) {
      execFileSync('docker', ['volume', 'rm', '-f', chatVolumeName(chatId, part)]);
    }
  });

  it("keeps a chat's files when its container is replaced", async () => {
    const first = await create();
    // Fresh volumes are seeded from the image: still owned by the agent user.
    expect((await first.run({ command: 'stat -c %U /workspace /home/node' })).stdout).toBe('node\nnode\n');
    await first.writeTextFile({ path: 'app/index.html', content: '<h1>todo</h1>' });
    await first.run({ command: 'echo remembered > ~/.agent-memory' });
    await first.destroy(); // the container is gone for good

    const second = await create();
    try {
      expect(await second.readTextFile({ path: 'app/index.html' })).toBe('<h1>todo</h1>');
      expect((await second.run({ command: 'cat ~/.agent-memory' })).stdout).toBe('remembered\n');
    } finally {
      await second.destroy();
    }
  });
});
