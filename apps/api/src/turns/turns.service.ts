import { ConflictException, Injectable, Logger } from '@nestjs/common';
import type { HarnessAgentSession } from '@ai-sdk/harness/agent';
import { getHarnessErrorMessage } from '@ai-sdk/harness/agent';
import {
  convertToModelMessages,
  createIdGenerator,
  createUIMessageStream,
  toUIMessageStream,
  type UIMessage,
} from 'ai';
import type { HarnessId } from '../agents/catalog.js';
import { getAgent } from '../agents/agents.js';
import { ChatsService } from '../chats/chats.service.js';
import { SandboxService } from '../sandbox/sandbox.service.js';
import type { OpenSandboxSession } from '../sandbox/opensandbox-session.js';

const generateMessageId = createIdGenerator({ prefix: 'msg', size: 16 });

/**
 * The agent turn loop: one user message in, one streamed assistant message out.
 * Runs the chat's harness inside the chat's sandbox and persists both messages.
 */
@Injectable()
export class TurnsService {
  private readonly logger = new Logger(TurnsService.name);
  // Live harness sessions, reused across turns so the agent keeps its context.
  private readonly sessions = new Map<string, { session: HarnessAgentSession; sandboxId: string }>();
  // Chats with a turn in progress: one turn at a time per chat.
  private readonly running = new Set<string>();

  constructor(
    private readonly chats: ChatsService,
    private readonly sandboxes: SandboxService,
  ) {}

  /** Starts a turn and returns its UI message stream (SSE chunks for useChat). */
  async start(chatId: string, message: UIMessage) {
    const chat = await this.chats.get(chatId);
    if (this.running.has(chatId)) throw new ConflictException('The agent is still working on the previous message');
    this.running.add(chatId);

    try {
      await this.chats.saveMessage(chatId, message);
      const history = await this.chats.messages(chatId);

      return createUIMessageStream({
        originalMessages: history,
        generateId: generateMessageId,
        // Errors before or during the turn reach the client as an error part, not a dropped connection.
        onError: getHarnessErrorMessage,
        execute: async ({ writer }) => {
          const sandbox = await this.sandboxes.ensure(chatId);
          const agent = getAgent(chat.harness as HarnessId, chat.model);
          const session = await this.session(chatId, sandbox, () => agent.createSession({ sessionId: chatId, sandboxSession: sandbox }));
          // The session holds the conversation; send only the new message.
          const result = await agent.stream({ session, messages: await convertToModelMessages([message]) });
          writer.merge(toUIMessageStream({ stream: result.stream, onError: getHarnessErrorMessage }));
        },
        onEnd: async ({ responseMessage }) => {
          try {
            if (responseMessage.parts.length > 0) await this.chats.saveMessage(chatId, responseMessage);
          } finally {
            this.running.delete(chatId);
          }
        },
      });
    } catch (error) {
      this.running.delete(chatId);
      throw error;
    }
  }

  /** The chat's harness session, created on first use or when its sandbox was replaced. */
  private async session(chatId: string, sandbox: OpenSandboxSession, create: () => Promise<HarnessAgentSession>) {
    const live = this.sessions.get(chatId);
    if (live?.sandboxId === sandbox.id) return live.session;
    const session = await create();
    this.sessions.set(chatId, { session, sandboxId: sandbox.id });
    this.logger.log(`Harness session started for chat ${chatId} in sandbox ${sandbox.id}`);
    return session;
  }
}
