import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { UIMessage } from 'ai';
import { asc, desc, eq } from 'drizzle-orm';
import { isSupported } from '../agents/catalog.js';
import { InjectDb, type Db } from '../db/db.module.js';
import { chats, messages, sandboxes } from '../db/schema.js';
import { SandboxService } from '../sandbox/sandbox.service.js';

@Injectable()
export class ChatsService {
  constructor(
    @InjectDb() private readonly db: Db,
    private readonly sandboxes: SandboxService,
  ) {}

  // Sidebar list: each chat with its sandbox's status and id (null until it first starts).
  list() {
    return this.db
      .select({
        id: chats.id,
        title: chats.title,
        harness: chats.harness,
        model: chats.model,
        updatedAt: chats.updatedAt,
        sandboxStatus: sandboxes.status,
        sandboxId: sandboxes.sandboxId,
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
    const saved = await this.db
      .insert(messages)
      .values(values)
      // Only a message of this same chat may be updated: ids come from the client.
      .onConflictDoUpdate({ target: messages.id, set: { parts: values.parts }, setWhere: eq(messages.chatId, chatId) })
      .returning({ id: messages.id });
    if (saved.length === 0) throw new ConflictException('A message with this id belongs to another chat');
    await this.db.update(chats).set({ updatedAt: new Date() }).where(eq(chats.id, chatId));
  }

  async create(input: { harness: string; model: string; title?: string }) {
    const [chat] = await this.db.insert(chats).values(input).returning();
    return chat;
  }

  /**
   * Renames the chat and/or changes its agent and model. The agent and model are fixed once
   * the first message is sent: the agent's session (its memory) belongs to that harness.
   */
  async update(id: string, changes: { title?: string; harness?: string; model?: string }) {
    const chat = await this.get(id);
    const harness = changes.harness ?? chat.harness;
    const model = changes.model ?? chat.model;
    if (harness !== chat.harness || model !== chat.model) {
      if (!isSupported(harness, model)) throw new BadRequestException('Unsupported harness/model');
      const [first] = await this.db.select({ id: messages.id }).from(messages).where(eq(messages.chatId, id)).limit(1);
      if (first) throw new ConflictException('The agent and model are fixed once the chat has messages');
    }
    const [updated] = await this.db
      .update(chats)
      .set({ title: changes.title ?? chat.title, harness, model, updatedAt: new Date() })
      .where(eq(chats.id, id))
      .returning();
    return updated;
  }

  async remove(id: string) {
    await this.get(id);
    await this.sandboxes.destroy(id);
    // Messages and the sandbox row go with it (ON DELETE CASCADE).
    const deleted = await this.db.delete(chats).where(eq(chats.id, id)).returning({ id: chats.id });
    if (deleted.length === 0) throw new NotFoundException('Chat not found');
  }
}
