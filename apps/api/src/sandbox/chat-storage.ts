import type { Sandbox } from '@alibaba-group/opensandbox';
import type { OpenSandboxSession } from './opensandbox-session.js';

export type SandboxVolume = NonNullable<Parameters<typeof Sandbox.create>[0]['volumes']>[number];

/**
 * Where a chat's state lives, separate from any one container: the app the agent
 * builds (/workspace) and the agent's own data (/home/node). Containers are
 * disposable; a replacement sandbox gets the same state back through this.
 *
 * Today: Docker named volumes via OpenSandbox. An object-storage implementation
 * (the "idle stop, seamless resume" stretch goal) would mount nothing, download
 * the state in restore(), and add a save() before stopping a sandbox.
 */
export interface ChatStorage {
  /** Volumes to mount when the chat's sandbox is created. */
  volumes(chatId: string): SandboxVolume[];
  /** Called once a new sandbox for the chat is up, before anything else runs in it. */
  restore(chatId: string, sandbox: OpenSandboxSession): Promise<void>;
}

/** Volume names are derived from the chat id, so any sandbox of the chat finds them. */
export const chatVolumeName = (chatId: string, part: 'workspace' | 'home') => `aw-chat-${chatId}-${part}`;

/**
 * One Docker named volume per chat and mount point. OpenSandbox creates them on
 * first use and keeps them when a sandbox is deleted; nothing to restore, the
 * files are already there. OpenSandbox has no API to delete a volume, so volumes
 * of deleted chats are removed by `pnpm clean:volumes`.
 */
export const volumeChatStorage: ChatStorage = {
  volumes: (chatId) => [
    mount(chatVolumeName(chatId, 'workspace'), '/workspace'),
    mount(chatVolumeName(chatId, 'home'), '/home/node'),
  ],
  restore: async () => {},
};

function mount(claimName: string, mountPath: string): SandboxVolume {
  // An empty new volume is seeded by Docker from the image, so ownership (node) carries over.
  return { name: claimName, pvc: { claimName, createIfNotExists: true }, mountPath };
}
