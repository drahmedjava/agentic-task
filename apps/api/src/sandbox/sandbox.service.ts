import { Injectable, Logger } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { InjectDb, type Db } from '../db/db.module.js';
import { sandboxes, type Sandbox } from '../db/schema.js';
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
export class SandboxService {
  private readonly logger = new Logger(SandboxService.name);
  // Live sessions in this process, and in-flight ensure() calls so concurrent
  // callers share one container.
  private readonly sessions = new Map<string, OpenSandboxSession>();
  private readonly pending = new Map<string, Promise<OpenSandboxSession>>();

  constructor(@InjectDb() private readonly db: Db) {}

  /** Returns the chat's running sandbox, reattaching to it or creating one if needed. */
  ensure(chatId: string): Promise<OpenSandboxSession> {
    let promise = this.pending.get(chatId);
    if (!promise) {
      promise = this.connectOrCreate(chatId).finally(() => this.pending.delete(chatId));
      this.pending.set(chatId, promise);
    }
    return promise;
  }

  /** Current status, checked against OpenSandbox so a container that died shows as an error. */
  async state(chatId: string): Promise<SandboxState | null> {
    // A start in flight is "starting", even before it has written its first row update.
    if (this.pending.has(chatId)) return { status: 'starting', error: null };
    const row = await this.row(chatId);
    if (!row) return null;

    // "starting" with nothing in flight means the backend restarted mid-create: start again.
    if (row.status === 'starting') {
      this.ensure(chatId).catch(() => {});
      return toState(row);
    }
    if (row.status !== 'ready') return toState(row);

    const live = row.sandboxId ? await getOpenSandboxState(row.sandboxId).catch(() => null) : null;
    if (live === 'Running') return toState(row);
    this.sessions.delete(chatId);
    return this.save(chatId, { status: 'error', error: 'The sandbox stopped unexpectedly. Send a message or restart it to get a new one.' });
  }

  /** Kills the chat's sandbox (and any orphan from a crash mid-create). */
  async destroy(chatId: string) {
    // Let an in-flight start finish first, or its container would outlive the chat.
    await this.pending.get(chatId)?.catch(() => {});
    this.sessions.delete(chatId);
    await killOpenSandboxes({ chatId }).catch((e) => this.logger.warn(`Cleanup for chat ${chatId} failed: ${e}`));
  }

  private async connectOrCreate(chatId: string): Promise<OpenSandboxSession> {
    const cached = this.sessions.get(chatId);
    const row = await this.row(chatId);
    if (cached && row?.status === 'ready') return cached;

    // Reattach to the container this chat already has (e.g. after a backend restart).
    if (row?.sandboxId && (await getOpenSandboxState(row.sandboxId).catch(() => null)) === 'Running') {
      try {
        const session = await connectOpenSandbox(row.sandboxId);
        this.sessions.set(chatId, session);
        await this.save(chatId, { status: 'ready', error: null });
        return session;
      } catch (e) {
        this.logger.warn(`Reattach to ${row.sandboxId} failed, creating a new sandbox: ${e}`);
      }
    }

    // Otherwise start fresh. Kill leftovers first so a chat never owns two containers.
    await this.save(chatId, { status: 'starting', error: null, sandboxId: null });
    try {
      await killOpenSandboxes({ chatId });
      const session = await createOpenSandbox({ metadata: { app: 'agent-workspace', chatId } });
      this.sessions.set(chatId, session);
      await this.save(chatId, { status: 'ready', sandboxId: session.id });
      return session;
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      this.logger.error(`Sandbox for chat ${chatId} failed to start: ${message}`);
      await this.save(chatId, { status: 'error', error: message });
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
