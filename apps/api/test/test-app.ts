import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { ModelMessage, TextStreamPart, ToolSet } from 'ai';
import { Agents } from '../src/agents/agents.js';
import { AppModule } from '../src/app.module.js';
import { SandboxService } from '../src/sandbox/sandbox.service.js';

type Part = TextStreamPart<ToolSet>;

/**
 * What the fake agent "says" in a turn: stream parts, as a harness would produce them.
 * It gets the new messages (e.g. an answered question) and the turn's abort signal.
 */
export type Script = (turn: { messages: ModelMessage[]; abortSignal?: AbortSignal }) => AsyncIterable<Part>;

/** A scripted agent: no harness, no model calls. Everything after it is the real turn loop. */
export class FakeAgents {
  script: Script = async function* () {
    yield* step(text('Hello'));
  };

  get() {
    return {
      createSession: async () => ({ detach: async () => ({ fake: true }) }),
      stream: async ({ messages, abortSignal }: { messages: ModelMessage[]; abortSignal?: AbortSignal }) => ({
        stream: toStream(started(this.script({ messages, abortSignal }))),
      }),
    } as unknown as ReturnType<Agents['get']>;
  }
}

/** Harness streams open with a start part, as the real ones do. */
async function* started(parts: AsyncIterable<Part>): AsyncIterable<Part> {
  yield { type: 'start' } as Part;
  yield* parts;
}

function toStream<T>(parts: AsyncIterable<T>): ReadableStream<T> {
  const iterator = parts[Symbol.asyncIterator]();
  return new ReadableStream<T>({
    async pull(controller) {
      const { value, done } = await iterator.next();
      if (done) controller.close();
      else controller.enqueue(value);
    },
  });
}

/** A sandbox that is always ready and accepts every command and file. */
const fakeSandbox = {
  run: async () => ({ exitCode: 0, stdout: '', stderr: '' }),
  stat: async () => null,
  writeBinaryFile: async () => {},
  addRequestTransformations: async () => {},
};
const fakeSandboxes = {
  ensure: async () => fakeSandbox,
  ready: async () => fakeSandbox,
  state: async () => ({ status: 'ready', error: null }),
  destroy: async () => {},
};

/** The real API (HTTP, Postgres, Redis) with the fake agent and sandbox, on a random port. */
export async function startTestApp() {
  const agents = new FakeAgents();
  const module = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(Agents)
    .useValue(agents)
    .overrideProvider(SandboxService)
    .useValue(fakeSandboxes)
    .compile();
  const app = module.createNestApplication<NestExpressApplication>({ logger: false });
  app.setGlobalPrefix('api');
  await app.listen(0, '127.0.0.1');
  const { port } = app.getHttpServer().address() as { port: number };
  return { app: app as INestApplication, agents, api: apiClient(`http://127.0.0.1:${port}/api`) };
}

function apiClient(base: string) {
  const call = (method: string, path: string, body?: unknown) =>
    fetch(`${base}${path}`, {
      method,
      headers: { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  return {
    call,
    json: async <T = any>(method: string, path: string, body?: unknown): Promise<T> => (await call(method, path, body)).json(),
    /** Sends a message and reads the whole SSE answer. */
    send: async (chatId: string, message: unknown) => (await call('POST', `/chats/${chatId}/messages`, { message })).text(),
  };
}

// ---- stream part helpers -----------------------------------------------------

let ids = 0;
const usage = { inputTokens: 1, outputTokens: 1, totalTokens: 2 };

export function text(value: string): Part[] {
  const id = `t${++ids}`;
  return [
    { type: 'text-start', id },
    { type: 'text-delta', id, text: value },
    { type: 'text-end', id },
  ] as Part[];
}

export function toolCall(toolName: string, input: unknown, toolCallId = `c${++ids}`): Part {
  return { type: 'tool-call', toolCallId, toolName, input, dynamic: true } as Part;
}

export function toolResult(toolName: string, toolCallId: string, output: unknown): Part {
  return { type: 'tool-result', toolCallId, toolName, input: {}, output, dynamic: true } as Part;
}

/** One model call: its parts between start-step and finish-step. */
export async function* step(parts: Part[], finishReason = 'stop'): AsyncGenerator<Part> {
  yield { type: 'start-step', request: {}, warnings: [] } as unknown as Part;
  yield* parts;
  yield { type: 'finish-step', finishReason, usage, response: {}, providerMetadata: undefined } as unknown as Part;
}

/** The end of a turn, as harnesses send it: usage for the reply is attached here. */
export function finish(): Part {
  return { type: 'finish', finishReason: 'stop', totalUsage: usage } as unknown as Part;
}

/** Resolves when the turn is stopped. */
export const aborted = (signal?: AbortSignal) =>
  new Promise<void>((resolve) => signal?.addEventListener('abort', () => resolve(), { once: true }));

export const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
