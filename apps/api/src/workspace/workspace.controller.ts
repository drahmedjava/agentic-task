import { BadRequestException, Controller, Get, NotFoundException, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { posix } from 'node:path';
import { ChatsService } from '../chats/chats.service.js';
import { PREVIEW_PORT, WORKSPACE_DIR } from '../sandbox/opensandbox-session.js';
import { startDevServer } from '../sandbox/dev-server.js';
import { SandboxService } from '../sandbox/sandbox.service.js';

export type WorkspaceEntry = { path: string; type: 'file' | 'directory' };

// Folders too big or too noisy to show; the agent can still use them.
const HIDDEN = ['node_modules', '.git', '.pnpm-store', '.next', 'dist', '.vite'];
const MAX_ENTRIES = 5000;
const MAX_VIEW_BYTES = 512 * 1024;

/** The workspace panel: the Files tab and the Preview tab. Never starts a sandbox. */
@Controller('chats/:id')
export class WorkspaceController {
  constructor(
    private readonly chats: ChatsService,
    private readonly sandboxes: SandboxService,
  ) {}

  /** Every file and folder under /workspace (paths relative to it), hidden folders pruned. */
  @Get('files')
  async list(@Param('id', ParseUUIDPipe) id: string): Promise<{ entries: WorkspaceEntry[]; truncated: boolean }> {
    const sandbox = await this.sandbox(id);
    const prune = HIDDEN.map((name) => `-name '${name}'`).join(' -o ');
    // %y is the type (f/d/l...), %P the path relative to the start folder.
    const { stdout } = await sandbox.run({
      command: `find . -mindepth 1 \\( ${prune} \\) -prune -o \\( -type f -o -type d \\) -printf '%y %P\\n' | head -n ${MAX_ENTRIES + 1}`,
    });
    const lines = stdout.split('\n').filter(Boolean);
    const entries = lines.slice(0, MAX_ENTRIES).map((line) => ({
      type: line[0] === 'd' ? ('directory' as const) : ('file' as const),
      path: line.slice(2),
    }));
    return { entries, truncated: lines.length > MAX_ENTRIES };
  }

  /** One file's text. Binary and very large files are described, not sent. */
  @Get('files/content')
  async read(@Param('id', ParseUUIDPipe) id: string, @Query('path') path: string | undefined) {
    const file = insideWorkspace(path);
    const sandbox = await this.sandbox(id);
    const stat = await sandbox.stat({ path: file });
    if (stat?.type !== 'file') throw new NotFoundException('File not found');
    if (stat.size > MAX_VIEW_BYTES) return { size: stat.size, content: null, reason: 'too-large' as const };

    const bytes = await sandbox.readBinaryFile({ path: file });
    if (!bytes) throw new NotFoundException('File not found');
    // A NUL byte in the first 8 KB is how git and grep tell binary from text.
    if (bytes.subarray(0, 8192).includes(0)) return { size: stat.size, content: null, reason: 'binary' as const };
    return { size: stat.size, content: new TextDecoder().decode(bytes), reason: null };
  }

  /**
   * Where the browser can load the app's dev server. OpenSandbox publishes the port at the
   * root of its own loopback address, so absolute asset paths and HMR websockets just work.
   * `running` is whether anything answers there yet.
   */
  @Get('preview')
  async preview(@Param('id', ParseUUIDPipe) id: string) {
    const sandbox = await this.sandbox(id);
    const { url } = await sandbox.getPortEndpoint({ port: PREVIEW_PORT });
    const running = await fetch(url, { signal: AbortSignal.timeout(2000) }).then(
      (res) => (void res.body?.cancel(), true),
      () => false,
    );
    return { url, running };
  }

  /** Runs the workspace's start-server.sh (e.g. after the dev server crashed). */
  @Post('preview/start')
  async startPreview(@Param('id', ParseUUIDPipe) id: string) {
    return { result: await startDevServer(await this.sandbox(id)) };
  }

  private async sandbox(chatId: string) {
    await this.chats.get(chatId);
    const sandbox = await this.sandboxes.ready(chatId);
    if (!sandbox) throw new NotFoundException('The sandbox is not running');
    return sandbox;
  }
}

/** Rejects paths that would leave /workspace (`..`, absolute paths elsewhere). */
function insideWorkspace(path: string | undefined) {
  if (!path) throw new BadRequestException('path is required');
  const file = posix.resolve(WORKSPACE_DIR, path);
  if (!file.startsWith(`${WORKSPACE_DIR}/`)) throw new BadRequestException('path must be inside the workspace');
  return file;
}
