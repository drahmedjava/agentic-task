import { Module } from '@nestjs/common';
import { HealthController } from './health.controller.js';
import { DbModule } from './db/db.module.js';
import { Agents } from './agents/agents.js';
import { AgentsController } from './agents/agents.controller.js';
import { ChatsController } from './chats/chats.controller.js';
import { ChatsService } from './chats/chats.service.js';
import { SandboxController } from './sandbox/sandbox.controller.js';
import { SandboxService } from './sandbox/sandbox.service.js';
import { TurnsController } from './turns/turns.controller.js';
import { TurnsService } from './turns/turns.service.js';
import { AgentSessions } from './turns/agent-sessions.js';
import { ResumableStreams } from './turns/resumable-streams.js';
import { WorkspaceController } from './workspace/workspace.controller.js';

@Module({
  imports: [DbModule],
  controllers: [HealthController, AgentsController, ChatsController, SandboxController, TurnsController, WorkspaceController],
  providers: [Agents, ChatsService, SandboxService, TurnsService, AgentSessions, ResumableStreams],
})
export class AppModule {}
