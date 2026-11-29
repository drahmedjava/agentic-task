import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { eq, inArray } from 'drizzle-orm';
import { InjectDb, type Db } from '../db/db.module.js';
import { sandboxes, type Sandbox } from '../db/schema.js';
import { volumeChatStorage, type ChatStorage } from './chat-storage.js';
import { config } from '../config.js';
import { startDevServer } from './dev-server.js';
import { scrubSavedKeys } from './scrub-saved-keys.js';
import {
  connectOpenSandbox,
  createOpenSandbox,
  getOpenSandboxState,
  killOpenSandboxes,
  type OpenSandboxSession,
} from './opensandbox-session.js';

export type SandboxState = Pick<Sandbox, 'status' | 'error'>;

/**
 * One OpenSandbox container per chat. The row in `sandboxes` is the source of
 * truth for its id and status, so a backend restart reattaches instead of
 * creating a new container.
 */
@Injectable()
export class SandboxService implements OnApplicationBootstrap {
  private readonly logger = new Logger(SandboxService.name);
  // Live sessions in this process, and in-flight ensure() calls so concurrent
  // callers share one container.
  private readonly sessions = new Map<string, OpenSandboxSession>();
  private readonly pending = new Map<string, Promise<OpenSandboxSession>>();
  // The chat's files outlive its containers; swap this for object storage later.
  private readonly storage: ChatStorage = volumeChatStorage;

  constructor(@InjectDb() private readonly db: Db) {}

  /**
   * After a restart (of the API, Docker or the machine), a chat's row can say "ready" while
   * its container is gone. Such chats become "stopped", with no sandbox id, so the sidebar
   * tells the truth; nothing starts until the chat is opened. A row left "starting" was cut
   * off mid-create: its leftover container, if any, is removed too.
   */
  async onApplicationBootstrap() {
    const rows = await this.db.query.sandboxes.findMany({ where: inArray(sandboxes.status, ['ready', 'starting']) });
    const stopped = await Promise.all(
      rows.map(async ({ chatId, status, sandboxId }) => {
        // Running or outdated (replaced at its next start) stays; so does one we can't check.
        if (status === 'ready' && (await liveness(sandboxId)) !== 'gone') return false;
        if (status === 'starting') await killOpenSandboxes({ chatId }).catch(() => {});
        await this.save(chatId, { status: 'stopped', sandboxId: null, error: null });
        return true;
      }),
    );
    const count = stopped.filter(Boolean).length;
    if (count) this.logger.log(`${count} chat(s) had no running sandbox; marked stopped until opened`);
  }

  /** Returns the chat's running sandbox, reattaching to it or creating one if needed. */
  ensure(chatId: string): Promise<OpenSandboxSession> {
    let promise = this.pending.get(chatId);
    if (!promise) {
      promise = this.connectOrCreate(chatId).finally(() => this.pending.delete(chatId));
      this.pending.set(chatId, promise);
    }
    return promise;
  }

  /**
   * Current status, checked against OpenSandbox. A ready sandbox whose container
   * died is replaced automatically, once: if that attempt fails the status is
   * "error", and "error" is never retried automatically (no restart loops).
   */
  async state(chatId: string): Promise<SandboxState | null> {
    const row = await this.row(chatId);
    // A start in flight is "starting", even before it has written its first row update.
    // Not when the row is "ready": then it is only a quick reattach (every turn does one).
    if (this.pending.has(chatId) && row?.status !== 'ready') return { status: 'starting', error: null };
    if (!row) return null;

    // "stopped" waits for the chat to be opened (POST /sandbox), "error" for Restart.
    if (row.status !== 'ready') return toState(row);

    const live = await liveness(row.sandboxId);
    if (live === 'running' || live === 'outdated') return toState(row);
    // Can't tell whether the container is alive: report it, change nothing, check again next poll.
    if (live === 'unreachable') return { status: 'error', error: UNREACHABLE };
    this.logger.warn(`Sandbox ${row.sandboxId} of chat ${chatId} is gone; starting a new one`);
    this.ensure(chatId).catch(() => {});
    return { status: 'starting', error: null };
  }

  /** The chat's sandbox if it is already ready, else null. Never starts one (for read-only views). */
  async ready(chatId: string): Promise<OpenSandboxSession | null> {
    const state = await this.state(chatId);
    return state?.status === 'ready' ? this.ensure(chatId) : null;
  }

  /** Kills the chat's sandbox (and any orphan from a crash mid-create). */
  async destroy(chatId: string) {
    // Let an in-flight start finish first, or its container would outlive the chat.
    await this.pending.get(chatId)?.catch(() => {});
    this.sessions.delete(chatId);
    await killOpenSandboxes({ chatId }).catch((e) => this.logger.warn(`Cleanup for chat ${chatId} failed: ${e}`));
  }

  private async connectOrCreate(chatId: string): Promise<OpenSandboxSession> {
    const row = await this.row(chatId);

    // Reuse the chat's container if it is still running: from this process's cache,
    // or by reattaching (e.g. after a backend restart). Never trust the cache alone.
    const live = await liveness(row?.sandboxId ?? null);
    if (live === 'unreachable') throw new Error(UNREACHABLE); // never replace a sandbox we can't see
    if (live === 'running' && row?.sandboxId) {
      try {
        const cached = this.sessions.get(chatId);
        const session = cached?.id === row.sandboxId ? cached : await connectOpenSandbox(row.sandboxId);
        this.sessions.set(chatId, session);
        await this.save(chatId, { status: 'ready', error: null });
        return session;
      } catch (e) {
        this.logger.warn(`Reattach to ${row.sandboxId} failed, creating a new sandbox: ${e}`);
      }
    }

    if (live === 'outdated') this.logger.log(`Sandbox ${row?.sandboxId} of chat ${chatId} is outdated; replacing it`);
    // Otherwise start fresh. Kill leftovers first so a chat never owns two containers.
    this.sessions.delete(chatId);
    await this.save(chatId, { status: 'starting', error: null, sandboxId: null });
    try {
      await killOpenSandboxes({ chatId });
      const session = await createOpenSandbox({
        metadata: { app: 'agent-workspace', chatId },
        volumes: this.storage.volumes(chatId),
      });
      await this.storage.restore(chatId, session);
      await scrubSavedKeys(session, [config.ANTHROPIC_API_KEY, config.OPENROUTER_API_KEY]);
      this.sessions.set(chatId, session);
      await this.save(chatId, { status: 'ready', sandboxId: session.id });
      // A new container has no processes: bring the app's dev server back, without waiting for it.
      startDevServer(session).catch((e) => this.logger.warn(`Dev server for chat ${chatId} didn't start: ${e}`));
      return session;
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      this.logger.error(`Sandbox for chat ${chatId} failed to start: ${message}`);
      await this.save(chatId, { status: 'error', error: `Could not start the sandbox: ${message}` });
      throw e;
    }
  }

  private async row(chatId: string) {
    return this.db.query.sandboxes.findFirst({ where: eq(sandboxes.chatId, chatId) });
  }

  private async save(chatId: string, values: Partial<Omit<Sandbox, 'chatId'>>): Promise<SandboxState> {
    const set = { ...values, updatedAt: new Date() };
    const [row] = await this.db
      .insert(sandboxes)
      .values({ chatId, status: 'starting', ...set })
      .onConflictDoUpdate({ target: sandboxes.chatId, set })
      .returning({ status: sandboxes.status, error: sandboxes.error });
    return row;
  }
}

const toState = ({ status, error }: Sandbox): SandboxState => ({ status, error });

const UNREACHABLE = "Can't reach the sandbox service. Retrying…";

/**
 * "gone" means OpenSandbox says so; "unreachable" means we couldn't ask it. "outdated" is
 * running but of an older generation: it keeps serving until the chat's next start
 * (ensure), which replaces it, so a running turn is never cut off.
 */
async function liveness(sandboxId: string | null): Promise<'running' | 'outdated' | 'gone' | 'unreachable'> {
  if (!sandboxId) return 'gone';
  try {
    const sandbox = await getOpenSandboxState(sandboxId);
    if (sandbox?.state !== 'Running') return 'gone';
    return sandbox.current ? 'running' : 'outdated';
  } catch {
    return 'unreachable';
  }
}
