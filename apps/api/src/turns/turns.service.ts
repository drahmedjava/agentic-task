import { BadRequestException, ConflictException, Injectable, Logger } from '@nestjs/common';
import type { HarnessAgentSession } from '@ai-sdk/harness/agent';
import { getHarnessErrorMessage } from '@ai-sdk/harness/agent';
import {
  convertToModelMessages,
  createIdGenerator,
  createUIMessageStream,
  isToolUIPart,
  toUIMessageStream,
  type UIMessage,
} from 'ai';
import type { HarnessId } from '../agents/catalog.js';
import { getAgent } from '../agents/agents.js';
import { ChatsService } from '../chats/chats.service.js';
import { SandboxService } from '../sandbox/sandbox.service.js';
import { AgentSessions } from './agent-sessions.js';
import { withAttachmentsInSandbox } from './attachments.js';
import { ResumableStreams } from './resumable-streams.js';

const generateMessageId = createIdGenerator({ prefix: 'msg', size: 16 });

/**
 * The agent turn loop: one user message in, one streamed assistant message out.
 * Runs the chat's harness inside the chat's sandbox and persists both messages.
 */
@Injectable()
export class TurnsService {
  private readonly logger = new Logger(TurnsService.name);
  // Chats with a turn in progress (one at a time per chat): how to stop it, and a
  // promise that resolves once the turn is saved.
  private readonly running = new Map<string, { abort: AbortController; saved: Promise<void> }>();

  constructor(
    private readonly chats: ChatsService,
    private readonly sandboxes: SandboxService,
    private readonly agentSessions: AgentSessions,
    private readonly streams: ResumableStreams,
  ) {}

  /**
   * Starts a turn and returns its UI message stream (SSE chunks for useChat).
   * `message` is a new user message, or the latest assistant message with the user's
   * answer to the agent's question: the harness then continues the paused turn and
   * the answer streams into that same message.
   */
  async start(chatId: string, message: UIMessage) {
    const chat = await this.chats.get(chatId);
    if (message.role === 'assistant') await this.assertIsLatest(chatId, message);
    if (this.running.has(chatId)) throw new ConflictException('The agent is still working on the previous message');
    let saved!: () => void;
    const abort = new AbortController();
    this.running.set(chatId, { abort, saved: new Promise<void>((resolve) => (saved = resolve)) });
    const finish = () => {
      this.running.delete(chatId);
      saved();
    };

    try {
      await this.chats.saveMessage(chatId, message);
      const history = await this.chats.messages(chatId);
      let session: HarnessAgentSession | undefined;
      // Unknown errors are masked for the client (getHarnessErrorMessage), so log them here.
      const onError = (error: unknown) => {
        this.logger.error(`Turn in chat ${chatId} failed: ${error instanceof Error ? error.stack : error}`);
        return getHarnessErrorMessage(error);
      };

      return createUIMessageStream({
        originalMessages: history,
        generateId: generateMessageId,
        // Errors before or during the turn reach the client as an error part, not a dropped connection.
        onError,
        execute: async ({ writer }) => {
          try {
            const sandbox = await this.sandboxes.ensure(chatId);
            const agent = getAgent(chat.harness as HarnessId, chat.model);
            session = await this.agentSessions.open(chatId, agent, sandbox, abort.signal);
            // The session holds the conversation; send only the new message (for an answer,
            // the harness takes the trailing tool result and continues the paused turn).
            const result = await agent.stream({
              session,
              messages: await convertToModelMessages([await withAttachmentsInSandbox(sandbox, message)]),
              abortSignal: abort.signal,
            });
            writer.merge(toUIMessageStream({ stream: result.stream, onError }));
          } catch (error) {
            if (!abort.signal.aborted) throw error; // stopped before the agent started: not an error
          }
        },
        onEnd: async ({ responseMessage, isAborted }) => {
          try {
            const answer = isAborted ? markUnfinishedToolsStopped(responseMessage) : responseMessage;
            if (answer.parts.length > 0) await this.chats.saveMessage(chatId, answer);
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

/** Tool calls cut off by Stop would otherwise show as running forever. */
function markUnfinishedToolsStopped(message: UIMessage): UIMessage {
  const parts = message.parts.map((part) =>
    isToolUIPart(part) && (part.state === 'input-streaming' || part.state === 'input-available')
      ? ({ ...part, input: part.input ?? {}, state: 'output-error', errorText: 'Stopped by the user' } as UIMessage['parts'][number])
      : part,
  );
  return { ...message, parts };
}
