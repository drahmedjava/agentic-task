import type { Experimental_SandboxSession as SandboxSession, UIMessage } from 'ai';
import { posix } from 'node:path';

/** Where attached files land in the sandbox, relative to /workspace. */
export const ATTACHMENTS_DIR = 'attachments';

/**
 * Prepares a user message's attachments for the agent. Every file is saved into the
 * sandbox and the agent is told its path, so it can read it or use it in the app.
 * Images also stay inline so the model sees them: harnesses accept images, not other files.
 */
export async function withAttachmentsInSandbox(sandbox: SandboxSession, message: UIMessage): Promise<UIMessage> {
  if (!message.parts.some((part) => part.type === 'file')) return message;

  const parts: UIMessage['parts'] = [];
  for (const part of message.parts) {
    if (part.type !== 'file') {
      parts.push(part);
      continue;
    }
    const path = await freePath(sandbox, part.filename ?? 'file');
    await sandbox.writeBinaryFile({ path, content: decodeDataUrl(part.url) });
    parts.push({ type: 'text', text: `[The user attached a file, saved at ${path} (${part.mediaType}).]` });
    if (part.mediaType.startsWith('image/')) parts.push(part);
  }
  return { ...message, parts };
}

/**
 * attachments/<timestamp>_<name>, e.g. 2026-11-28_14-03-05_report.pdf (UTC), so files sort
 * by when they were attached; <name>-1, -2... if one of that name landed in the same second.
 */
async function freePath(sandbox: SandboxSession, filename: string, now = new Date()) {
  // Keep the name readable, drop anything that could leave the folder or confuse a shell.
  const name = posix.basename(filename).replace(/[^\w.-]+/g, '_').replace(/^\.+/, '') || 'file';
  const safe = `${timestamp(now)}_${name}`;
  const ext = posix.extname(safe);
  const stem = safe.slice(0, safe.length - ext.length);
  for (let n = 0; ; n++) {
    const path = posix.join(ATTACHMENTS_DIR, n ? `${stem}-${n}${ext}` : safe);
    if (!(await sandbox.stat({ path }))) return path;
  }
}

/** 2026-11-28T14:03:05.123Z -> 2026-11-28_14-03-05: no colons, which some tools and filesystems reject. */
function timestamp(date: Date) {
  return date.toISOString().slice(0, 19).replace('T', '_').replaceAll(':', '-');
}

/** The browser sends attachments as base64 data URLs. */
function decodeDataUrl(url: string): Uint8Array {
  const match = /^data:[^,]*;base64,(.*)$/s.exec(url);
  if (!match) throw new Error('Attachments must be base64 data URLs');
  return Buffer.from(match[1], 'base64');
}
