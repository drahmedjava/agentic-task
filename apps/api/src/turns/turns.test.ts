import type { INestApplication } from '@nestjs/common';
import type { UIMessage } from 'ai';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';
import { aborted, finish, sleep, startTestApp, step, text, toolCall, toolResult, type FakeAgents } from '../../test/test-app.js';
import { DB } from '../db/db.module.js';
import { chats, messages } from '../db/schema.js';
import { TurnsService } from './turns.service.js';

let app: INestApplication;
let agents: FakeAgents;
let api: Awaited<ReturnType<typeof startTestApp>>['api'];
let chatId: string;

beforeAll(async () => ({ app, agents, api } = await startTestApp()));
afterAll(() => app.close());
beforeEach(async () => {
  chatId = (await api.json('POST', '/chats', { harness: 'claude-code', model: 'claude-sonnet-5-5' })).id;
});

const userMessage = (text: string) => ({ id: `u-${crypto.randomUUID()}`, role: 'user', parts: [{ type: 'text', text }] });
const history = () => api.json<UIMessage[]>('GET', `/chats/${chatId}/messages`);
const lastParts = async () => (await history()).at(-1)!.parts as Array<Record<string, any>>;
const until = async (check: () => Promise<boolean>) => {
  for (let i = 0; i < 100 && !(await check()); i++) await sleep(50);
};

test('a turn streams the answer and saves both messages', async () => {
  agents.script = async function* () {
    yield* step([toolCall('bash', { command: 'ls' }, 'c1'), toolResult('bash', 'c1', 'index.html')], 'tool-calls');
    yield* step(text('Built it.'));
  };
  const sse = await api.send(chatId, userMessage('Build an app'));
  expect(sse).toContain('"delta":"Built it."');

  const saved = await history();
  expect(saved.map((m) => m.role)).toEqual(['user', 'assistant']);
  expect(saved[1].parts).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ type: 'dynamic-tool', toolName: 'bash', state: 'output-available' }),
      expect.objectContaining({ type: 'text', text: 'Built it.' }),
    ]),
  );
});

test("a reply's tokens and cost are priced per model and saved with it", async () => {
  agents.script = async function* () {
    yield* step(text('Hi')); // the fake step reports 1 input and 1 output token, model: the chat's
    yield finish();
  };
  const sse = await api.send(chatId, userMessage('Hello'));
  expect(sse).toContain('"messageMetadata"');
  const reply = (await history()).at(-1)!;
  // Sonnet 5.5: 1 input token × $2 + 1 output token × $10, per million.
  expect(reply.metadata).toEqual({
    usage: {
      models: [{ model: 'claude-sonnet-5-5', input: 1, cacheRead: 0, cacheWrite: 0, output: 1, cost: 12 / 1e6 }],
      cost: 12 / 1e6,
      context: { used: 1, limit: 1_000_000 },
    },
    worked: { ms: expect.any(Number), since: null },
  });
});

test('the time worked counts up while the agent works, and is saved when it stops', async () => {
  agents.script = async function* () {
    await sleep(300);
    yield* step(text('Done'));
    yield finish();
  };
  const sse = await api.send(chatId, userMessage('Go'));
  // The UI counts up live from the turn's start, then shows the total.
  expect(sse).toMatch(/"worked":\{"ms":0,"since":\d+\}/);
  const { worked } = (await history()).at(-1)!.metadata as { worked: { ms: number; since: null } };
  expect(worked.since).toBeNull();
  expect(worked.ms).toBeGreaterThanOrEqual(300);
  expect(worked.ms).toBeLessThan(2000);
});

test('an answered question keeps adding to the same reply, but waiting for it does not count as time worked', async () => {
  agents.script = async function* () {
    await sleep(200);
    yield* step([toolCall('askUserQuestions', { questions: [{ id: 'db', question: 'Which storage?' }] }, 'q')], 'tool-calls');
    yield finish();
  };
  await api.send(chatId, userMessage('Build a todo app'));
  const asked = (await history()).at(-1)!;
  const before = (asked.metadata as any).worked.ms;
  expect(before).toBeGreaterThanOrEqual(200);

  await sleep(500); // the user takes their time to answer
  agents.script = async function* () {
    await sleep(200);
    yield* step(text('Using SQLite.'));
    yield finish();
  };
  const parts = asked.parts.map((p: any) => (p.toolCallId === 'q' ? { ...p, state: 'output-available', output: { answers: [] } } : p));
  await api.send(chatId, { ...asked, parts });

  const { worked, usage } = (await history()).at(-1)!.metadata as any;
  expect(usage.models[0].input).toBe(2); // one fake input token per turn, in one reply
  const after = worked.ms;
  expect(after - before).toBeGreaterThanOrEqual(200); // the second stretch counts…
  expect(after - before).toBeLessThan(500); // …the wait doesn't
});

test('only one turn runs at a time per chat', async () => {
  agents.script = async function* ({ abortSignal }) {
    yield* step(text('Working'));
    await aborted(abortSignal);
  };
  const first = api.send(chatId, userMessage('One'));
  await until(async () => (await history()).length > 0);
  expect((await api.call('POST', `/chats/${chatId}/messages`, { message: userMessage('Two') })).status).toBe(409);
  await api.call('POST', `/chats/${chatId}/stop`);
  await first;
});

test('Stop mid-tool-call ends the turn and keeps the partial answer', async () => {
  agents.script = async function* ({ abortSignal }) {
    yield* text('Starting the server');
    yield toolCall('bash', { command: 'pnpm dev' }, 'long');
    await aborted(abortSignal); // the tool never finishes
    yield { type: 'abort' } as never;
  };
  const answer = api.send(chatId, userMessage('Run it'));
  await until(async () => (await history()).length > 0);
  await sleep(100);
  expect((await api.call('POST', `/chats/${chatId}/stop`)).status).toBe(204);
  await answer;

  const reply = (await history()).at(-1)!;
  expect((reply.metadata as any).worked).toEqual({ ms: expect.any(Number), since: null }); // stopped: still counted
  const parts = reply.parts as Array<Record<string, any>>;
  expect(parts).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ type: 'text', text: 'Starting the server' }),
      expect.objectContaining({ toolCallId: 'long', state: 'output-error', errorText: 'Stopped by the user' }),
    ]),
  );
});

test('a refreshed page resumes the answer that is still streaming', async () => {
  agents.script = async function* () {
    yield { type: 'start-step', request: {}, warnings: [] } as never;
    yield { type: 'text-start', id: 'r' } as never;
    for (const word of ['one ', 'two ', 'three']) {
      yield { type: 'text-delta', id: 'r', text: word } as never;
      await sleep(150);
    }
    yield { type: 'text-end', id: 'r' } as never;
  };
  const answer = api.send(chatId, userMessage('Count'));
  await sleep(200); // mid-answer: the "page" reloads now
  const resumed = await api.call('GET', `/chats/${chatId}/stream`);
  expect(resumed.status).toBe(200);
  const replay = await resumed.text();
  // Replayed from the start, then followed to the end.
  expect(replay).toContain('"delta":"one "');
  expect(replay).toContain('"delta":"three"');
  await answer;
  // Nothing left to resume once the answer is saved.
  expect((await api.call('GET', `/chats/${chatId}/stream`)).status).toBe(204);
});

test('a question survives a reload, and answering continues the same message', async () => {
  agents.script = async function* () {
    yield* step([toolCall('askUserQuestions', { questions: [{ id: 'db', question: 'Which storage?' }] }, 'q1')], 'tool-calls');
  };
  await api.send(chatId, userMessage('Build a todo app'));

  // After a reload: the question is still open.
  const [, asked] = await history();
  expect(asked.parts).toEqual(expect.arrayContaining([expect.objectContaining({ toolCallId: 'q1', state: 'input-available' })]));

  let answerSeen: unknown;
  agents.script = async function* ({ messages }) {
    answerSeen = messages.at(-1);
    yield* step(text('Using SQLite.'));
  };
  const parts = asked.parts.map((p: any) => (p.toolCallId === 'q1' ? { ...p, state: 'output-available', output: { answers: [{ questionId: 'db', freeform: 'SQLite' }] } } : p));
  await api.send(chatId, { ...asked, parts });

  expect(JSON.stringify(answerSeen)).toContain('SQLite'); // the agent got the answer
  const saved = await history();
  expect(saved).toHaveLength(2); // continued in the same message, no new one
  expect(saved[1].id).toBe(asked.id);
  expect(saved[1].parts).toEqual(expect.arrayContaining([expect.objectContaining({ type: 'text', text: 'Using SQLite.' })]));
});

test('only the latest assistant message can be answered', async () => {
  await api.send(chatId, userMessage('Hi'));
  const [, first] = await history();
  await api.send(chatId, userMessage('Again'));
  expect((await api.call('POST', `/chats/${chatId}/messages`, { message: first })).status).toBe(400);
});

test('finished steps are saved while the turn is still running', async () => {
  agents.script = async function* ({ abortSignal }) {
    yield* step([toolCall('bash', { command: 'ls' }, 's1'), toolResult('bash', 's1', 'ok')], 'tool-calls');
    await aborted(abortSignal); // the second step never comes, as if the backend died here
  };
  const answer = api.send(chatId, userMessage('Go'));
  await until(async () => (await history()).length === 2);
  expect(await lastParts()).toEqual(expect.arrayContaining([expect.objectContaining({ toolCallId: 's1', state: 'output-available' })]));
  await api.call('POST', `/chats/${chatId}/stop`);
  await answer;
});

test('a backend restart closes interrupted turns and marks their cut-off tool calls', async () => {
  // State a crash mid-turn leaves behind: a stream pointer and a running tool call.
  const db = app.get(DB);
  await db.update(chats).set({ activeStreamId: 'gone' }).where(eq(chats.id, chatId));
  await db.insert(messages).values({
    id: `crashed-${chatId}`,
    chatId,
    role: 'assistant',
    parts: [{ type: 'dynamic-tool', toolName: 'bash', toolCallId: 'x', state: 'input-available', input: {} }],
  });

  await app.get(TurnsService).onModuleInit(); // what runs when the API starts again

  expect(await lastParts()).toEqual([expect.objectContaining({ state: 'output-error', errorText: 'Interrupted: the server restarted' })]);
  expect((await api.call('GET', `/chats/${chatId}/stream`)).status).toBe(204);
});

test('a sandbox dying mid-turn ends the turn with a clear error and marks the cut-off tool', async () => {
  agents.script = async function* () {
    yield* text('Editing');
    yield toolCall('bash', { command: 'pnpm build' }, 'dead');
    throw new Error('bridge closed before the turn finished.');
  };
  const sse = await api.send(chatId, userMessage('Build'));
  expect(sse).toContain('its sandbox stopped');
  expect(await lastParts()).toEqual(
    expect.arrayContaining([expect.objectContaining({ toolCallId: 'dead', state: 'output-error', errorText: 'Interrupted' })]),
  );  // Failed: the time worked until then is still saved.
  expect(((await history()).at(-1)!.metadata as any).worked).toEqual({ ms: expect.any(Number), since: null });
});
