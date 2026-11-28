import { Module } from '@nestjs/common';
import { HealthController } from './health.controller.js';
import { DbModule } from './db/db.module.js';
import { AgentsController } from './agents/agents.controller.js';
import { ChatsController } from './chats/chats.controller.js';
import { ChatsService } from './chats/chats.service.js';

@Module({
  imports: [DbModule],
  controllers: [HealthController, AgentsController, ChatsController],
  providers: [ChatsService],
})
export class AppModule {}
