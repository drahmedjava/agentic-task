import { Injectable, NotFoundException } from '@nestjs/common';
import type { UIMessage } from 'ai';
import { asc, desc, eq } from 'drizzle-orm';
import { InjectDb, type Db } from '../db/db.module.js';
import { chats, messages, sandboxes } from '../db/schema.js';
import { SandboxService } from '../sandbox/sandbox.service.js';

@Injectable()
export class ChatsService {
  constructor(
    @InjectDb() private readonly db: Db,
    private readonly sandboxes: SandboxService,
  ) {}

  // Sidebar list: each chat with its sandbox status (null until first message).
  list() {
    return this.db
      .select({
        id: chats.id,
        title: chats.title,
        harness: chats.harness,
        model: chats.model,
        updatedAt: chats.updatedAt,
        sandboxStatus: sandboxes.status,
      })
      .from(chats)
      .leftJoin(sandboxes, eq(sandboxes.chatId, chats.id))
      .orderBy(desc(chats.updatedAt));
  }

  async get(id: string) {
    const chat = await this.db.query.chats.findFirst({ where: eq(chats.id, id) });
    if (!chat) throw new NotFoundException('Chat not found');
    return chat;
  }

  async getWithMessages(id: string) {
    const chat = await this.get(id);
    return { ...chat, messages: await this.messages(id) };
  }

  /** The chat's messages as AI SDK UIMessages, oldest first. */
  async messages(chatId: string): Promise<UIMessage[]> {
    const rows = await this.db
      .select({ id: messages.id, role: messages.role, parts: messages.parts })
      .from(messages)
      .where(eq(messages.chatId, chatId))
      .orderBy(asc(messages.createdAt));
    return rows as UIMessage[];
  }

  /** Inserts or replaces a message (an assistant message is saved again as it grows). */
  async saveMessage(chatId: string, message: UIMessage) {
    const values = { id: message.id, chatId, role: message.role, parts: message.parts };
    await this.db
      .insert(messages)
      .values(values)
      .onConflictDoUpdate({ target: messages.id, set: { parts: values.parts } });
    await this.db.update(chats).set({ updatedAt: new Date() }).where(eq(chats.id, chatId));
  }

  async create(input: { harness: string; model: string; title?: string }) {
    const [chat] = await this.db.insert(chats).values(input).returning();
    return chat;
  }

  async rename(id: string, title: string) {
    const [chat] = await this.db
      .update(chats)
      .set({ title, updatedAt: new Date() })
      .where(eq(chats.id, id))
      .returning();
    if (!chat) throw new NotFoundException('Chat not found');
    return chat;
  }

  async remove(id: string) {
    await this.get(id);
    await this.sandboxes.destroy(id);
    // Messages and the sandbox row go with it (ON DELETE CASCADE).
    const deleted = await this.db.delete(chats).where(eq(chats.id, id)).returning({ id: chats.id });
    if (deleted.length === 0) throw new NotFoundException('Chat not found');
  }
}
