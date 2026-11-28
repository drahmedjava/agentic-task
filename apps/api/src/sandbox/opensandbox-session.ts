import { posix } from 'node:path';
import type {
  HarnessV1NetworkSandboxSession,
  HarnessV1PortEndpoint,
  HarnessV1RequestTransformation,
} from '@ai-sdk/harness';
import type {
  Experimental_SandboxDirectoryEntry as SandboxDirectoryEntry,
  Experimental_SandboxFileStat as SandboxFileStat,
  Experimental_SandboxProcess as SandboxProcess,
  Experimental_SandboxRunOptions as SandboxRunOptions,
  Experimental_SandboxSession as SandboxSession,
  Experimental_SandboxSpawnOptions as SandboxSpawnOptions,
} from '@ai-sdk/provider-utils';
import { ConnectionConfig, Sandbox, SandboxManager, type Execution } from '@alibaba-group/opensandbox';
import { config } from '../config.js';
import { addToVault } from './credential-vault.js';
import { SANDBOX_NETWORK_POLICY } from './network-policy.js';
import type { SandboxVolume } from './chat-storage.js';

type SandboxRunResult = Awaited<ReturnType<SandboxSession['run']>>;

/** Where the agent builds the app. Owned by the `node` user in the sandbox image. */
export const WORKSPACE_DIR = '/workspace';
/** Port the harness bridge listens on inside the sandbox. */
export const BRIDGE_PORT = 4000;
/** Port the app's dev server must listen on; the UI previews it. */
export const PREVIEW_PORT = 8080;

/** Tells the agent about its environment; also used as the agent's instructions. */
export const SANDBOX_DESCRIPTION = [
  `You are in a Linux sandbox (Debian, Node 24, pnpm, Python 3 with pip and venv, git). Work in ${WORKSPACE_DIR}.`,
  `To show the user the app, run its dev server on port ${PREVIEW_PORT}, bound to 0.0.0.0.`,
  'The user sees that port in a live preview next to this chat.',
  `Put the command that starts it in ${WORKSPACE_DIR}/start-server.sh (e.g. \`pnpm dev --host 0.0.0.0 --port ${PREVIEW_PORT}\`), and start it`,
  'detached with `setsid nohup sh start-server.sh > /tmp/dev-server.log 2>&1 &` so it keeps running after your turn.',
  'The workspace runs start-server.sh again by itself whenever the sandbox restarts.',
].join('\n');

// Everything runs as the unprivileged `node` user (uid 1000) from the image:
// Claude Code refuses to skip permission prompts as root.
const AGENT_UID = 1000;
const AGENT_ENV = { HOME: '/home/node' };

const connectionConfig = new ConnectionConfig({
  domain: config.OPENSANDBOX_DOMAIN,
  apiKey: config.OPENSANDBOX_API_KEY,
});

/** Creates a fresh sandbox container. `env` is visible to every process inside it. */
export async function createOpenSandbox(options: {
  metadata: Record<string, string>;
  env?: Record<string, string>;
  volumes?: SandboxVolume[];
  abortSignal?: AbortSignal;
}): Promise<OpenSandboxSession> {
  const sandbox = await Sandbox.create({
    connectionConfig,
    image: config.SANDBOX_IMAGE,
    // We own the lifecycle (deleted with its chat), so no server-side expiry.
    timeoutSeconds: null,
    resource: { cpu: '2', memory: '4Gi' },
    env: {
      // OpenSandbox's startup waits until the egress proxy's CA has been unchanged this long
      // before trusting it (default 15 s, most of a cold start). The sidecar writes it before
      // the sandbox starts, and a watcher still picks up later rotations every 30 s.
      MITM_CA_STABILIZE_WINDOW: '1',
      ...options.env,
    },
    // Outbound traffic: denied except for the allowlist (model APIs, packages, git).
    networkPolicy: SANDBOX_NETWORK_POLICY,
    // The egress proxy that injects real keys outside the sandbox (see credential-vault.ts).
    credentialProxy: { enabled: true },
    metadata: { ...options.metadata, generation: SANDBOX_GENERATION },
    volumes: options.volumes,
    signal: options.abortSignal,
  });
  return new OpenSandboxSession(sandbox);
}

/** Reattaches to an existing sandbox, e.g. after a backend restart. Throws if it is gone. */
export async function connectOpenSandbox(sandboxId: string): Promise<OpenSandboxSession> {
  const sandbox = await Sandbox.connect({ connectionConfig, sandboxId });
  return new OpenSandboxSession(sandbox);
}

const manager = SandboxManager.create({ connectionConfig });

/** OpenSandbox lifecycle state ("Running", "Terminated", ...), or null if the sandbox is gone. */
/**
 * Bumped when existing sandboxes must be recreated to pick up a change (e.g. the network
 * policy and credential proxy): an older sandbox is replaced at its chat's next start.
 * 2: outbound traffic denied by default, keys brokered outside the sandbox.
 */
export const SANDBOX_GENERATION = '2';

/** The sandbox's state ("Running"...) and whether it is of the current generation; null if gone. */
export async function getOpenSandboxState(sandboxId: string) {
  const info = await nullIfMissing(() => manager.getSandboxInfo(sandboxId));
  if (!info) return null;
  return { state: info.status.state, current: info.metadata?.generation === SANDBOX_GENERATION };
}

/** Kills every sandbox whose metadata matches, e.g. all sandboxes of one chat. */
export async function killOpenSandboxes(metadata: Record<string, string>): Promise<void> {
  const { items } = await manager.listSandboxInfos({ metadata, pageSize: 100 });
  await Promise.all(items.map((s) => manager.killSandbox(s.id).catch(ignoreMissing)));
}

/**
 * The AI SDK harness sandbox interface, implemented on top of an OpenSandbox
 * container: file I/O and processes go through the sandbox's execd daemon,
 * ports are reached through execd's proxy endpoint.
 */
export class OpenSandboxSession implements HarnessV1NetworkSandboxSession {
  readonly id: string;
  readonly defaultWorkingDirectory = WORKSPACE_DIR;
  readonly ports = [BRIDGE_PORT, PREVIEW_PORT];
  readonly description = SANDBOX_DESCRIPTION;

  // File operations run as the agent user so the agent can edit what we write.
  private readonly files;

  constructor(readonly sandbox: Sandbox) {
    this.id = sandbox.id;
    this.files = sandbox.filesWithIdentity(AGENT_UID, AGENT_UID);
  }

  // ---- files ---------------------------------------------------------------

  readFile = async ({ path }: { path: string }) => {
    const bytes = await this.readBinaryFile({ path });
    if (bytes === null) return null;
    return new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(bytes);
        controller.close();
      },
    });
  };

  readBinaryFile = ({ path }: { path: string }) =>
    nullIfMissing(() => this.files.readBytes(this.abs(path)));

  readTextFile = async (options: { path: string; encoding?: string; startLine?: number; endLine?: number }) => {
    const bytes = await this.readBinaryFile(options);
    if (bytes === null) return null;
    const text = new TextDecoder(options.encoding ?? 'utf-8').decode(bytes);
    if (options.startLine === undefined && options.endLine === undefined) return text;
    const lines = text.split('\n');
    return lines.slice((options.startLine ?? 1) - 1, options.endLine ?? lines.length).join('\n');
  };

  writeFile = async ({ path, content }: { path: string; content: ReadableStream<Uint8Array> }) => {
    await this.write(path, content);
  };

  writeBinaryFile = async ({ path, content }: { path: string; content: Uint8Array }) => {
    await this.write(path, content);
  };

  writeTextFile = async ({ path, content, encoding }: { path: string; content: string; encoding?: string }) => {
    if (encoding && !/^utf-?8$/i.test(encoding)) throw new Error(`Unsupported encoding: ${encoding}`);
    await this.write(path, content);
  };

  stat = async ({ path }: { path: string }): Promise<SandboxFileStat | null> => {
    const file = this.abs(path);
    const info = await nullIfMissing(() => this.files.getFileInfo([file]));
    const entry = info?.[file];
    if (!entry) return null;
    const type = entry.type === 'file' || entry.type === 'directory' ? entry.type : 'other';
    return { type, size: entry.size ?? 0 };
  };

  listDirectory = async ({ path }: { path: string }): Promise<SandboxDirectoryEntry[] | null> => {
    const dir = this.abs(path);
    const stat = await this.stat({ path: dir });
    if (stat === null) return null;
    if (stat.type !== 'directory') throw new Error(`Not a directory: ${dir}`);
    const entries = await this.files.listDirectory({ path: dir, depth: 1 });
    return entries
      .filter((e) => e.path !== dir && posix.dirname(e.path) === dir)
      .map((e) => ({ name: posix.basename(e.path), type: e.type ?? 'other' }));
  };

  deleteFile = async ({ path }: { path: string }) => {
    const stat = await this.stat({ path });
    if (stat === null) return false;
    if (stat.type === 'directory') throw new Error(`Is a directory: ${this.abs(path)}`);
    await this.files.deleteFiles([this.abs(path)]);
    return true;
  };

  private async write(path: string, data: string | Uint8Array | ReadableStream<Uint8Array>) {
    const file = this.abs(path);
    await this.files.createDirectories([{ path: posix.dirname(file), mode: 755 }]);
    await this.files.writeFiles([{ path: file, data, mode: 644 }]);
  }

  // ---- processes -----------------------------------------------------------

  // The interface overloads spawn on `stdin`; the stdin variant always throws here,
  // so the cast to the overloaded type is safe.
  spawn = (async (options: SandboxSpawnOptions): Promise<SandboxProcess> => {
    // execd has no stdin channel. The spec says to reject before starting the command.
    if (options.stdin) throw new Error('OpenSandbox sessions do not support stdin');
    options.abortSignal?.throwIfAborted();

    const stdout = pushStream();
    const stderr = pushStream();
    let commandId: string | undefined;
    let markStarted!: () => void;
    const started = new Promise<void>((resolve) => (markStarted = resolve));

    const finished = this.sandbox.commands
      .run(
        options.command,
        {
          workingDirectory: this.abs(options.workingDirectory ?? '.'),
          envs: { ...AGENT_ENV, ...options.env },
          uid: AGENT_UID,
          gid: AGENT_UID,
        },
        {
          skipAccumulation: true, // long-running processes: stream only, don't buffer
          onInit: (init) => {
            commandId = init.id;
            markStarted();
          },
          onStdout: (m) => stdout.push(m.text),
          onStderr: (m) => stderr.push(m.text),
        },
        options.abortSignal,
      )
      .then(exitCodeOf)
      .finally(() => {
        markStarted();
        stdout.close();
        stderr.close();
      });
    // Callers may never call wait() (e.g. a background server); the failure still
    // reaches anyone who does, but must not crash the process as an unhandled rejection.
    finished.catch(() => {});

    // Killing needs the command id, which arrives with the first stream event.
    const kill = async () => {
      await started;
      if (commandId) await this.sandbox.commands.interrupt(commandId).catch(() => {});
    };
    options.abortSignal?.addEventListener('abort', () => void kill(), { once: true });

    return {
      stdout: stdout.stream,
      stderr: stderr.stream,
      wait: async () => ({ exitCode: await finished }),
      kill,
    };
  }) as unknown as SandboxSession['spawn'];

  run = async (options: SandboxRunOptions): Promise<SandboxRunResult> => {
    const proc = await this.spawn({ ...options, stdin: false });
    const [stdout, stderr, { exitCode }] = await Promise.all([
      new Response(proc.stdout).text(),
      new Response(proc.stderr).text(),
      proc.wait(),
    ]);
    const max = options.maxOutputLength;
    if (max === undefined) return { exitCode, stdout, stderr };
    return {
      exitCode,
      stdout: stdout.slice(0, max),
      stderr: stderr.slice(0, max),
      stdoutLength: stdout.length,
      stderrLength: stderr.length,
    };
  };

  // ---- network and lifecycle -----------------------------------------------

  /**
   * Credential brokering. Because this exists, the harness puts only placeholder keys in
   * the sandbox and hands us the real ones here, which go to the vault outside it.
   */
  addRequestTransformations = async (transformations: ReadonlyArray<HarnessV1RequestTransformation>) => {
    await addToVault(this.sandbox, transformations);
  };

  getPortEndpoint = async ({ port, protocol = 'http' }: { port: number; protocol?: 'http' | 'https' | 'ws' }) => {
    // Endpoint looks like "127.0.0.1:42243/proxy/4000" (execd's port proxy, loopback only).
    const { endpoint, headers } = await this.sandbox.getEndpoint(port);
    const scheme = protocol === 'ws' ? 'ws' : 'http';
    return { url: `${scheme}://${endpoint}`, headers } satisfies HarnessV1PortEndpoint;
  };

  /** @deprecated Required by the interface; use getPortEndpoint. */
  getPortUrl = async (options: { port: number; protocol?: 'http' | 'https' | 'ws' }) =>
    (await this.getPortEndpoint(options)).url;

  stop = async () => {
    await this.sandbox.kill().catch(ignoreMissing);
  };

  destroy = async () => {
    await this.stop();
    await this.sandbox.close();
  };

  /** Files and processes only: no lifecycle or network control. Handed to agent tools. */
  restricted = (): SandboxSession => ({
    description: this.description,
    readFile: this.readFile,
    readBinaryFile: this.readBinaryFile,
    readTextFile: this.readTextFile,
    writeFile: this.writeFile,
    writeBinaryFile: this.writeBinaryFile,
    writeTextFile: this.writeTextFile,
    stat: this.stat,
    listDirectory: this.listDirectory,
    deleteFile: this.deleteFile,
    spawn: this.spawn,
    run: this.run,
  });

  /** Relative paths resolve against the workspace, as the interface requires. */
  private abs(path: string) {
    return posix.resolve(WORKSPACE_DIR, path);
  }
}

// ---- helpers ---------------------------------------------------------------

function exitCodeOf(execution: Execution): number {
  return execution.exitCode ?? (execution.error ? 1 : 0);
}

/** A ReadableStream fed by callbacks (execd delivers output as text events). */
function pushStream() {
  const encoder = new TextEncoder();
  let controller!: ReadableStreamDefaultController<Uint8Array>;
  let closed = false;
  const stream = new ReadableStream<Uint8Array>({ start: (c) => void (controller = c) });
  return {
    stream,
    push: (text: string) => {
      if (!closed) controller.enqueue(encoder.encode(text));
    },
    close: () => {
      if (!closed) controller.close();
      closed = true;
    },
  };
}

function isMissing(error: unknown) {
  const e = error as { statusCode?: number; status?: number; message?: string };
  return e?.statusCode === 404 || e?.status === 404 || /not found|no such file/i.test(e?.message ?? '');
}

async function nullIfMissing<T>(fn: () => Promise<T>): Promise<T | null> {
  try {
    return await fn();
  } catch (error) {
    if (isMissing(error)) return null;
    throw error;
  }
}

function ignoreMissing(error: unknown) {
  if (!isMissing(error)) throw error;
}
