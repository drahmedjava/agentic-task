import {
  BadRequestException,
  Controller,
  Get,
  Header,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  StreamableFile,
} from '@nestjs/common';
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
const MAX_IMAGE_BYTES = 20 * 1024 * 1024;

// Images the browser can show in an <img>, by extension.
const IMAGE_TYPES: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.bmp': 'image/bmp',
  '.ico': 'image/x-icon',
  '.svg': 'image/svg+xml',
};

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

  /**
   * One file's text. Images are named as such, for the browser to load from files/raw.
   * Other binary and very large files are described, not sent.
   */
  @Get('files/content')
  async read(@Param('id', ParseUUIDPipe) id: string, @Query('path') path: string | undefined) {
    const file = insideWorkspace(path);
    const sandbox = await this.sandbox(id);
    const stat = await sandbox.stat({ path: file });
    if (stat?.type !== 'file') throw new NotFoundException('File not found');
    if (imageType(file)) {
      const tooLarge = stat.size > MAX_IMAGE_BYTES;
      return { size: stat.size, content: null, reason: tooLarge ? ('too-large' as const) : ('image' as const) };
    }
    if (stat.size > MAX_VIEW_BYTES) return { size: stat.size, content: null, reason: 'too-large' as const };

    const bytes = await sandbox.readBinaryFile({ path: file });
    if (!bytes) throw new NotFoundException('File not found');
    const content = decodeText(bytes);
    return content === null
      ? { size: stat.size, content: null, reason: 'binary' as const }
      : { size: stat.size, content, reason: null };
  }

  /**
   * An image's bytes, for an <img> in the Files tab. The CSP keeps an SVG opened on its
   * own from running scripts with the API's origin.
   */
  @Get('files/raw')
  @Header('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; sandbox")
  @Header('X-Content-Type-Options', 'nosniff')
  @Header('Cache-Control', 'no-store')
  async raw(@Param('id', ParseUUIDPipe) id: string, @Query('path') path: string | undefined) {
    const file = insideWorkspace(path);
    const type = imageType(file);
    if (!type) throw new BadRequestException('Only images are served raw');
    const sandbox = await this.sandbox(id);
    const stat = await sandbox.stat({ path: file });
    if (stat?.type !== 'file') throw new NotFoundException('File not found');
    if (stat.size > MAX_IMAGE_BYTES) throw new BadRequestException('Image too large');
    const bytes = await sandbox.readBinaryFile({ path: file });
    if (!bytes) throw new NotFoundException('File not found');
    return new StreamableFile(bytes, { type, length: bytes.length });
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

function imageType(file: string): string | undefined {
  return IMAGE_TYPES[posix.extname(file).toLowerCase()];
}

/**
 * The file as text, or null if it is really binary. A NUL byte in the first 8 KB is how
 * git and grep spot binary, but UTF-16 text is full of NULs, so that is checked first;
 * and text with a stray NUL or two still shows, as long as nearly all of it reads as text.
 */
export function decodeText(bytes: Uint8Array): string | null {
  const encoding = utf16Encoding(bytes);
  if (encoding) return new TextDecoder(encoding).decode(bytes); // drops the BOM
  if (!bytes.subarray(0, 8192).includes(0)) return new TextDecoder().decode(bytes);

  const text = new TextDecoder().decode(bytes);
  let odd = 0;
  for (const char of text) {
    // Control characters other than tab, newline, carriage return and form feed, and
    // U+FFFD, which stands in for bytes that are not valid UTF-8.
    if (/[\x00-\x08\x0b\x0e-\x1f\x7f\ufffd]/.test(char)) odd++;
  }
  return odd / Math.max(text.length, 1) < 0.02 ? text.replaceAll('\0', '\u2400') : null;
}

/** utf-16le/be from a byte-order mark, or from NULs in every other byte (ASCII-range text). */
function utf16Encoding(bytes: Uint8Array): 'utf-16le' | 'utf-16be' | null {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return 'utf-16le';
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return 'utf-16be';
  const sample = bytes.subarray(0, 8192 - (Math.min(bytes.length, 8192) % 2));
  if (sample.length < 4) return null;
  let evenNuls = 0;
  let oddNuls = 0;
  for (let i = 0; i < sample.length; i += 2) {
    if (sample[i] === 0) evenNuls++;
    if (sample[i + 1] === 0) oddNuls++;
  }
  const pairs = sample.length / 2;
  if (oddNuls / pairs > 0.9 && evenNuls / pairs < 0.1) return 'utf-16le';
  if (evenNuls / pairs > 0.9 && oddNuls / pairs < 0.1) return 'utf-16be';
  return null;
}
