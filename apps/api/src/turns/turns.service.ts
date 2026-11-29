import { BadRequestException, ConflictException, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import type { HarnessAgentSession } from '@ai-sdk/harness/agent';
import { getHarnessErrorMessage } from '@ai-sdk/harness/agent';
import {
  convertToModelMessages,
  createIdGenerator,
  createUIMessageStream,
  getToolName,
  isToolUIPart,
  toUIMessageStream,
  type UIMessage,
} from 'ai';
import type { HarnessId } from '../agents/catalog.js';
import { Agents, credentialRules } from '../agents/agents.js';
import { ChatsService } from '../chats/chats.service.js';
import { SandboxService } from '../sandbox/sandbox.service.js';
import { AgentSessions } from './agent-sessions.js';
import { withAttachmentsInSandbox } from './attachments.js';
import { withHandoff } from './handoff.js';
import { UsageMeter, type ReplyUsage } from './usage.js';
import { ResumableStreams } from './resumable-streams.js';
import { WorkClock, withWorked, workedOf } from './worked.js';

const generateMessageId = createIdGenerator({ prefix: 'msg', size: 16 });

/**
 * The agent turn loop: one user message in, one streamed assistant message out.
 * Runs the chat's harness inside the chat's sandbox and persists both messages.
 */
@Injectable()
export class TurnsService implements OnModuleInit {
  private readonly logger = new Logger(TurnsService.name);
  // Chats with a turn in progress (one at a time per chat): how to stop it, and a
  // promise that resolves once the turn is saved.
  private readonly running = new Map<string, { abort: AbortController; saved: Promise<void> }>();

  constructor(
    private readonly chats: ChatsService,
    private readonly sandboxes: SandboxService,
    private readonly agentSessions: AgentSessions,
    private readonly streams: ResumableStreams,
    private readonly agents: Agents,
  ) {}

  /**
   * Turns that were streaming when the API stopped are over: the answer is saved up to its
   * last finished step, and its unfinished tool calls are marked as interrupted. The turn in
   * the sandbox stops on its own once its host is gone (hostDisconnectTimeoutMs).
   */
  async onModuleInit() {
    for (const chatId of await this.streams.clearInterrupted()) {
      const last = (await this.chats.messages(chatId)).at(-1);
      if (last?.role === 'assistant') {
        await this.chats.saveMessage(chatId, markUnfinishedTools(last, 'Interrupted: the server restarted'));
      }
      this.logger.warn(`Turn in chat ${chatId} was interrupted by a restart`);
    }
  }

  /**
   * Starts a turn and returns its UI message stream (SSE chunks for useChat).
   * `message` is a new user message, or the latest assistant message with the user's
   * answer to the agent's question: the harness then continues the paused turn and
   * the answer streams into that same message.
   */
  async start(chatId: string, message: UIMessage) {
    const chat = await this.chats.get(chatId);
    // An answer keeps the reply's saved metadata (usage, time worked), never the client's.
    if (message.role === 'assistant') message = { ...message, metadata: (await this.assertIsLatest(chatId, message)).metadata };
    if (this.running.has(chatId)) throw new ConflictException('The agent is still working on the previous message');
    let saved!: () => void;
    const abort = new AbortController();
    this.running.set(chatId, { abort, saved: new Promise<void>((resolve) => (saved = resolve)) });
    const finish = () => {
      this.running.delete(chatId);
      saved();
    };

    // An answered question continues its reply, and the time it worked keeps adding up.
    const clock = new WorkClock(message.role === 'assistant' ? workedOf(message)?.ms : 0);

    try {
      await this.chats.saveMessage(chatId, message);
      const history = await this.chats.messages(chatId);
      let session: HarnessAgentSession | undefined;
      // Saves run one after another, so an earlier step's save can't overwrite a later one.
      let saving = Promise.resolve();
      const save = (answer: UIMessage) =>
        (saving = saving
          .then(() => (answer.parts.length > 0 ? this.chats.saveMessage(chatId, answer) : undefined))
          .catch((error) => this.logger.error(`Saving the answer in chat ${chatId} failed: ${error}`)));
      // Unknown errors are masked for the client (getHarnessErrorMessage), so log them here.
      // Not every error ends the turn (e.g. a tool the harness doesn't declare still runs).
      const onError = (error: unknown) => {
        this.logger.error(`Error in a turn of chat ${chatId}: ${error instanceof Error ? error.stack : error}`);
        const message = getHarnessErrorMessage(error);
        // The harness masks unknown errors as a generic one; most often the sandbox stopped.
        return message === GENERIC_ERROR ? UNEXPECTED_STOP : message;
      };

      return createUIMessageStream({
        originalMessages: history,
        generateId: generateMessageId,
        // Errors before or during the turn reach the client as an error part, not a dropped connection.
        onError,
        execute: async ({ writer }) => {
          try {
            const sandbox = await this.sandboxes.ensure(chatId);
            // Keys the adapters don't broker themselves (OpenRouter) go to the vault too.
            await sandbox.addRequestTransformations(credentialRules(chat.harness as HarnessId, chat.model));
            const agent = this.agents.get(chat.harness as HarnessId, chat.model);
            // An answered question continues its reply, and its usage keeps adding up.
            const meter = new UsageMeter(message.role === 'assistant' ? usageOf(message) : undefined);
            const opened = await this.agentSessions.open(chatId, agent, sandbox, abort.signal);
            session = opened.session;
            // A fresh session in a chat with history (e.g. after switching agent) gets a transcript.
            const earlier = history.filter((m) => m.id !== message.id);
            const prompt = opened.fresh && message.role === 'user' && earlier.length ? withHandoff(message, earlier) : message;
            // The session holds the conversation; send only the new message (for an answer,
            // the harness takes the trailing tool result and continues the paused turn).
            const result = await agent.stream({
              session,
              messages: await convertToModelMessages([await withAttachmentsInSandbox(sandbox, prompt)]),
              abortSignal: abort.signal,
            });
            writer.merge(
              toUIMessageStream({
                stream: result.stream,
                onError,
                // Tokens and cost per model, priced from our own table, and the time worked:
                // sent with the reply's last chunk and saved with it (usage.ts, worked.ts).
                messageMetadata: ({ part }) => {
                  // The UI counts up from when the turn started (starting the sandbox included).
                  // Sent with the start chunk: a chunk before it would open a second message.
                  if (part.type === 'start') return { worked: clock.running() };
                  if (part.type === 'finish-step') {
                    meter.step(part.response.modelId || chat.model, part.usage);
                    meter.reportCost(reportedCost(part.providerMetadata));
                  }
                  // Stopped or failed: the time worked still counts.
                  if (part.type === 'abort' || part.type === 'error') return { worked: clock.stopped() };
                  if (part.type !== 'finish') return undefined;
                  // Not in the finish part's type, but Claude Code sends its cost here.
                  meter.reportCost(reportedCost((part as { providerMetadata?: ProviderMetadata }).providerMetadata));
                  return { usage: meter.toJSON(), worked: clock.stopped() };
                },
              }),
            );
          } catch (error) {
            if (!abort.signal.aborted) throw error; // stopped before the agent started: not an error
          }
        },
        // Save the answer so far after every step (each model call, e.g. around tool calls),
        // so a backend crash mid-answer loses at most the step in progress.
        onStepEnd: ({ responseMessage }) => save(withWorked(responseMessage, clock)),
        onEnd: async ({ responseMessage, isAborted }) => {
          try {
            // Normally every tool call has its result by now; one that doesn't was cut off.
            const answer = withWorked(markUnfinishedTools(responseMessage, isAborted ? 'Stopped by the user' : 'Interrupted'), clock);
            await save(answer);
            if (session) await this.agentSessions.park(chatId, session);
            await this.streams.end(chatId);
          } catch (error) {
            this.logger.error(`Saving the end of a turn in chat ${chatId} failed: ${error}`);
          } finally {
            finish();
          }
        },
      });
    } catch (error) {
      finish();
      throw error;
    }
  }

  /** An answer may only update the chat's latest message, never rewrite history. */
  private async assertIsLatest(chatId: string, message: UIMessage) {
    const latest = (await this.chats.messages(chatId)).at(-1);
    if (latest?.id !== message.id || latest.role !== 'assistant') {
      throw new BadRequestException('Only the latest assistant message can be answered');
    }
    return latest;
  }

  /** Resolves once the chat's current turn (if any) has been saved. */
  async saved(chatId: string) {
    await this.running.get(chatId)?.saved;
  }

  /** Stops the chat's turn; the stream ends cleanly and the partial answer is saved. */
  stop(chatId: string) {
    this.running.get(chatId)?.abort.abort();
  }
}

const GENERIC_ERROR = getHarnessErrorMessage(new Error());
const UNEXPECTED_STOP = 'The agent stopped unexpectedly (for example, its sandbox stopped). Send your message again to continue.';

/**
 * Tool calls cut off (by Stop, a dead sandbox, a restart) would otherwise show as running
 * forever. A question waiting for its answer is not cut off: that is how a turn pauses.
 */
function markUnfinishedTools(message: UIMessage, reason: string): UIMessage {
  const parts = message.parts.map((part) =>
    isToolUIPart(part) &&
    getToolName(part) !== 'askUserQuestions' &&
    (part.state === 'input-streaming' || part.state === 'input-available')
      ? ({ ...part, input: part.input ?? {}, state: 'output-error', errorText: reason } as UIMessage['parts'][number])
      : part,
  );
  return { ...message, parts };
}

const usageOf = (message: UIMessage) => (message.metadata as { usage?: ReplyUsage } | undefined)?.usage;

/** The cost a harness reports itself: Claude Code a session total, OpenCode per model call. */
type ProviderMetadata = Record<string, Record<string, unknown>>;

function reportedCost(metadata: ProviderMetadata | undefined): number | undefined {
  const value = metadata?.['claude-code']?.costUsd ?? metadata?.opencode?.cost;
  return typeof value === 'number' ? value : undefined;
}
