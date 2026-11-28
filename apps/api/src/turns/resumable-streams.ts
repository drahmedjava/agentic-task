import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { generateId } from 'ai';
import { eq, isNotNull } from 'drizzle-orm';
import { createResumableStreamContext } from 'resumable-stream/redis';
import { InjectDb, type Db } from '../db/db.module.js';
import { chats } from '../db/schema.js';

/**
 * Each answer's SSE stream is also written to Redis, so a page refreshed mid-answer
 * can replay it from the start and keep following it. The chat row points at the
 * stream while it is active.
 */
@Injectable()
export class ResumableStreams implements OnModuleInit {
  private readonly logger = new Logger(ResumableStreams.name);
  // Long-running server: nothing to keep alive (waitUntil null). Redis from REDIS_URL.
  private readonly context = createResumableStreamContext({ waitUntil: null });

  constructor(@InjectDb() private readonly db: Db) {}

  /**
   * Streams active when the API stopped have no producer any more; resuming one would hang.
   * Assumes a single API instance (see DECISIONS.md).
   */
  async onModuleInit() {
    const cleared = await this.db
      .update(chats)
      .set({ activeStreamId: null })
      .where(isNotNull(chats.activeStreamId))
      .returning({ id: chats.id });
    if (cleared.length) this.logger.warn(`Cleared ${cleared.length} stream(s) interrupted by a restart`);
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
