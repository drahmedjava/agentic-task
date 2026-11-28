import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { startTestApp } from '../../test/test-app.js';

let app: INestApplication;
let api: Awaited<ReturnType<typeof startTestApp>>['api'];

beforeAll(async () => ({ app, api } = await startTestApp()));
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

test('agent and model can change until the first message, then they are fixed', async () => {
  const chat = await newChat();
  const changed = await api.json('PATCH', `/chats/${chat.id}`, { harness: 'opencode', model: 'anthropic/claude-sonnet-5-5' });
  expect(changed).toMatchObject({ harness: 'opencode', model: 'anthropic/claude-sonnet-5-5' });

  await api.send(chat.id, { id: 'u1', role: 'user', parts: [{ type: 'text', text: 'Hi' }] });
  const locked = await api.call('PATCH', `/chats/${chat.id}`, { model: 'openrouter/deepseek/deepseek-v4.1-flash' });
  expect(locked.status).toBe(409);
  // Renaming still works.
  expect((await api.call('PATCH', `/chats/${chat.id}`, { title: 'Renamed' })).status).toBe(200);
});
