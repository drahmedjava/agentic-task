import { Injectable, NotFoundException } from '@nestjs/common';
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
    const rows = await this.db
      .select({ id: messages.id, role: messages.role, parts: messages.parts })
      .from(messages)
      .where(eq(messages.chatId, id))
      .orderBy(asc(messages.createdAt));
    return { ...chat, messages: rows };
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
