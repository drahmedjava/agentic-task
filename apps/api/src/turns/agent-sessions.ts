import { Injectable, Logger } from '@nestjs/common';
import type { HarnessAgent, HarnessAgentResumeSessionState, HarnessAgentSession } from '@ai-sdk/harness/agent';
import { eq } from 'drizzle-orm';
import { InjectDb, type Db } from '../db/db.module.js';
import { agentSessions } from '../db/schema.js';
import type { OpenSandboxSession } from '../sandbox/opensandbox-session.js';

/**
 * A chat's harness session between turns. Each turn resumes it from the state saved
 * by the previous turn's detach(), so the agent's context survives backend restarts.
 */
@Injectable()
export class AgentSessions {
  private readonly logger = new Logger(AgentSessions.name);

  constructor(@InjectDb() private readonly db: Db) {}

  /**
   * Resumes the chat's session, or starts one if there is none (or it can't be resumed).
   * `fresh` tells the caller the agent has no memory of the chat so far.
   */
  async open(
    chatId: string,
    agent: Pick<HarnessAgent, 'createSession'>,
    sandbox: OpenSandboxSession,
    abortSignal?: AbortSignal,
  ): Promise<{ session: HarnessAgentSession; fresh: boolean }> {
    const saved = await this.db.query.agentSessions.findFirst({ where: eq(agentSessions.chatId, chatId) });
    if (saved) {
      try {
        const session = await agent.createSession({
          sessionId: chatId,
          sandboxSession: sandbox,
          resumeFrom: saved.state as HarnessAgentResumeSessionState,
          abortSignal,
        });
        return { session, fresh: false };
      } catch (error) {
        if (abortSignal?.aborted) throw error;
        // The agent loses its memory of the conversation, but the chat keeps working.
        this.logger.warn(`Could not resume the agent session of chat ${chatId}, starting a new one: ${error}`);
      }
    }
    // A bridge from a session we can no longer resume may still hold the bridge port;
    // the harness only replaces old bridges when resuming. Stop it before starting fresh.
    // ("[b]" keeps pkill from matching the shell running this command.)
    await sandbox.run({ command: "pkill -f '[b]ridge.mjs' || true" });
    return { session: await agent.createSession({ sessionId: chatId, sandboxSession: sandbox, abortSignal }), fresh: true };
  }

  /** Parks the session after a turn and saves what's needed to resume it. */
  async park(chatId: string, session: HarnessAgentSession) {
    const state = await session.detach();
    const values = { chatId, state, updatedAt: new Date() };
    await this.db
      .insert(agentSessions)
      .values(values)
      .onConflictDoUpdate({ target: agentSessions.chatId, set: { state, updatedAt: values.updatedAt } });
  }
}
