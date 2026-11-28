import { Injectable, Logger, OnApplicationShutdown } from '@nestjs/common';
import { generateId } from 'ai';
import { eq, isNotNull } from 'drizzle-orm';
import { createClient } from 'redis';
import { createResumableStreamContext } from 'resumable-stream/redis';
import { config } from '../config.js';
import { InjectDb, type Db } from '../db/db.module.js';
import { chats } from '../db/schema.js';

/**
 * Each answer's SSE stream is also written to Redis, so a page refreshed mid-answer
 * can replay it from the start and keep following it. The chat row points at the
 * stream while it is active.
 */
@Injectable()
export class ResumableStreams implements OnApplicationShutdown {
  private readonly logger = new Logger(ResumableStreams.name);
  private readonly publisher = this.redis('publisher');
  private readonly subscriber = this.redis('subscriber');
  // Long-running server: nothing to keep alive (waitUntil null).
  private readonly context = createResumableStreamContext({
    waitUntil: null,
    publisher: this.publisher,
    subscriber: this.subscriber,
  });

  constructor(@InjectDb() private readonly db: Db) {}

  /**
   * Our own Redis clients rather than the library's: those have no error listener, so a
   * Redis restart crashed the API. The client reconnects by itself; we only log the outage.
   */
  private redis(role: string) {
    const client = createClient({ url: config.REDIS_URL });
    let down = false;
    client.on('error', (error) => {
      if (!down) this.logger.warn(`Redis ${role} connection lost, reconnecting: ${error.message}`);
      down = true;
    });
    client.on('ready', () => {
      if (down) this.logger.log(`Redis ${role} reconnected`);
      down = false;
    });
    client.connect().catch(() => {}); // the error listener reports it; commands queue until connected
    return client;
  }

  async onApplicationShutdown() {
    await Promise.allSettled([this.publisher.close(), this.subscriber.close()]);
  }

  /**
   * Streams active when the API stopped have no producer any more; resuming one would hang.
   * Clears them and returns their chats. Assumes a single API instance (see DECISIONS.md).
   */
  async clearInterrupted(): Promise<string[]> {
    const cleared = await this.db
      .update(chats)
      .set({ activeStreamId: null })
      .where(isNotNull(chats.activeStreamId))
      .returning({ id: chats.id });
    return cleared.map((c) => c.id);
  }

  /** Starts copying a turn's SSE stream to Redis and marks it as the chat's active stream. */
  async publish(chatId: string, sse: ReadableStream<string>) {
    const streamId = generateId();
    await this.db.update(chats).set({ activeStreamId: streamId }).where(eq(chats.id, chatId));
    await this.context.createNewResumableStream(streamId, () => sse);
  }

  /** The chat's active stream replayed from the start, or null when nothing is streaming. */
  async resume(chatId: string): Promise<ReadableStream<string> | null> {
    const chat = await this.db.query.chats.findFirst({ where: eq(chats.id, chatId), columns: { activeStreamId: true } });
    if (!chat?.activeStreamId) return null;
    const stream = await this.context.resumeExistingStream(chat.activeStreamId);
    // Already finished (or expired): the saved message has it all. Also covers a turn
    // that ended before its stream id was recorded.
    if (!stream) await this.end(chatId);
    return stream ?? null;
  }

  /** True when the chat's answer has finished streaming but its turn hasn't cleared it yet. */
  async isFinishing(chatId: string) {
    const chat = await this.db.query.chats.findFirst({ where: eq(chats.id, chatId), columns: { activeStreamId: true } });
    return !!chat?.activeStreamId && (await this.context.hasExistingStream(chat.activeStreamId)) === 'DONE';
  }

  async end(chatId: string) {
    await this.db.update(chats).set({ activeStreamId: null }).where(eq(chats.id, chatId));
  }
}
