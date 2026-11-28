import { jsonb, pgTable, text, timestamp, uuid, index } from 'drizzle-orm/pg-core';

// A chat is bound to one harness (agent) and one model for its whole life.
export const chats = pgTable('chats', {
  id: uuid('id').primaryKey().defaultRandom(),
  title: text('title').notNull().default('New chat'),
  harness: text('harness').notNull(),
  model: text('model').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

// Messages are stored as AI SDK UIMessages: `parts` holds text, reasoning,
// tool calls and files exactly as the UI renders them.
export const messages = pgTable(
  'messages',
  {
    id: text('id').primaryKey(),
    chatId: uuid('chat_id')
      .notNull()
      .references(() => chats.id, { onDelete: 'cascade' }),
    role: text('role', { enum: ['user', 'assistant', 'system'] }).notNull(),
    parts: jsonb('parts').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('messages_chat_id_idx').on(t.chatId, t.createdAt)],
);

// One OpenSandbox sandbox per chat.
export const sandboxes = pgTable('sandboxes', {
  chatId: uuid('chat_id')
    .primaryKey()
    .references(() => chats.id, { onDelete: 'cascade' }),
  sandboxId: text('sandbox_id'),
  status: text('status', { enum: ['starting', 'ready', 'error', 'stopped'] }).notNull(),
  error: text('error'),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export type Chat = typeof chats.$inferSelect;
export type Message = typeof messages.$inferSelect;
export type Sandbox = typeof sandboxes.$inferSelect;
