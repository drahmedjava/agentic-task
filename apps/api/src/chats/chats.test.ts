import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { eq } from 'drizzle-orm';
import { startTestApp, step, text, type FakeAgents } from '../../test/test-app.js';
import { DB } from '../db/db.module.js';
import { chats } from '../db/schema.js';

let app: INestApplication;
let api: Awaited<ReturnType<typeof startTestApp>>['api'];
let agents: FakeAgents;

beforeAll(async () => ({ app, api, agents } = await startTestApp()));
afterAll(() => app.close());

const newChat = (body = { harness: 'claude-code', model: 'claude-sonnet-5-5' }) => api.json('POST', '/chats', body);

test('chats can be created, listed, renamed and deleted', async () => {
  const chat = await newChat();
  expect(chat).toMatchObject({ title: 'New chat', harness: 'claude-code' });

  await api.json('PATCH', `/chats/${chat.id}`, { title: 'Todo app' });
  const list = await api.json('GET', '/chats');
  expect(list.find((c: { id: string }) => c.id === chat.id)).toMatchObject({ title: 'Todo app' });

  expect((await api.call('DELETE', `/chats/${chat.id}`)).status).toBe(204);
  expect((await api.call('GET', `/chats/${chat.id}`)).status).toBe(404);
});

test('an unknown agent or model is rejected', async () => {
  expect((await api.call('POST', '/chats', { harness: 'claude-code', model: 'gpt-1' })).status).toBe(400);
  expect((await api.call('POST', '/chats', { harness: 'nope', model: 'claude-sonnet-5-5' })).status).toBe(400);
});

test('switching agent mid-project: divider, fresh session with a transcript, never during a turn', async () => {
  const chat = await newChat();
  // Before the first message: just a change, no divider.
  await api.json('PATCH', `/chats/${chat.id}`, { harness: 'opencode', model: 'anthropic/claude-sonnet-5-5' });
  expect(await api.json('GET', `/chats/${chat.id}/messages`)).toEqual([]);

  await api.send(chat.id, { id: `u-${crypto.randomUUID()}`, role: 'user', parts: [{ type: 'text', text: 'Build a todo app' }] });
  const switched = await api.json('PATCH', `/chats/${chat.id}`, { harness: 'pi', model: 'anthropic/claude-haiku-5-5' });
  expect(switched).toMatchObject({ harness: 'pi', model: 'anthropic/claude-haiku-5-5' });
  const history = await api.json('GET', `/chats/${chat.id}/messages`);
  expect(history.at(-1)).toMatchObject({
    role: 'system',
    parts: [{ type: 'data-switch', data: { to: { harness: 'pi', model: 'anthropic/claude-haiku-5-5' } } }],
  });

  // The new agent starts fresh and gets the chat so far in front of the new message.
  let seen = '';
  agents.script = async function* ({ messages }) {
    seen = JSON.stringify(messages);
    yield* step(text('Continuing.'));
  };
  await api.send(chat.id, { id: `u-${crypto.randomUUID()}`, role: 'user', parts: [{ type: 'text', text: 'Add a footer' }] });
  expect(seen).toContain('User: Build a todo app');
  expect(seen).toContain('switched the agent to pi');
  expect(seen).toContain('Add a footer');

  // Not while the agent is working.
  await app.get(DB).update(chats).set({ activeStreamId: 'running' }).where(eq(chats.id, chat.id));
  expect((await api.call('PATCH', `/chats/${chat.id}`, { model: 'anthropic/claude-sonnet-5-5' })).status).toBe(409);
});

test("a message id can't overwrite another chat's message", async () => {
  const [a, b] = [await newChat(), await newChat()];
  const message = { id: `u-${crypto.randomUUID()}`, role: 'user', parts: [{ type: 'text', text: 'Mine' }] };
  await api.send(a.id, message);
  const res = await api.call('POST', `/chats/${b.id}/messages`, { message: { ...message, parts: [{ type: 'text', text: 'Hijacked' }] } });
  expect(res.status).toBe(409);
  expect((await api.json('GET', `/chats/${a.id}/messages`))[0].parts).toEqual([{ type: 'text', text: 'Mine' }]);
});
