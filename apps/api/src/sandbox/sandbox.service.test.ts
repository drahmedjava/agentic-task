import { randomUUID } from 'node:crypto';
import { Test } from '@nestjs/testing';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { AppModule } from '../app.module.js';
import { DB, type Db } from '../db/db.module.js';
import { chats, sandboxes } from '../db/schema.js';
import { SandboxService } from './sandbox.service.js';

// Against the real Postgres and OpenSandbox server (no container is created).
let db: Db;
let service: SandboxService;
let close: () => Promise<void>;

beforeAll(async () => {
  const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app = module.createNestApplication({ logger: false });
  await app.init();
  db = app.get(DB);
  service = app.get(SandboxService);
  close = () => app.close();
});
afterAll(() => close());

async function chatWithSandbox(status: 'ready' | 'starting' | 'error', sandboxId: string | null) {
  const [chat] = await db.insert(chats).values({ harness: 'claude-code', model: 'claude-haiku-5-5' }).returning();
  await db.insert(sandboxes).values({ chatId: chat.id, status, sandboxId, error: status === 'error' ? 'boom' : null });
  return chat.id;
}
const rowOf = (chatId: string) => db.query.sandboxes.findFirst({ where: eq(sandboxes.chatId, chatId) });

test('on startup, chats whose sandbox is gone are marked stopped until they are opened', async () => {
  const gone = await chatWithSandbox('ready', randomUUID()); // e.g. Docker or the machine restarted
  const cutOff = await chatWithSandbox('starting', null); // the API died mid-create
  const failed = await chatWithSandbox('error', null); // waits for Restart: left alone

  await service.onApplicationBootstrap(); // what runs when the API starts

  expect(await rowOf(gone)).toMatchObject({ status: 'stopped', sandboxId: null, error: null });
  expect(await rowOf(cutOff)).toMatchObject({ status: 'stopped', sandboxId: null });
  expect(await rowOf(failed)).toMatchObject({ status: 'error', error: 'boom' });
  // Nothing starts on its own: polling a stopped chat leaves it stopped.
  expect(await service.state(gone)).toEqual({ status: 'stopped', error: null });
});
