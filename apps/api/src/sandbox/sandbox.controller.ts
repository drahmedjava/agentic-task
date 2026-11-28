import { Controller, Get, HttpCode, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { ChatsService } from '../chats/chats.service.js';
import { SandboxService } from './sandbox.service.js';

@Controller('chats/:id/sandbox')
export class SandboxController {
  constructor(
    private readonly chats: ChatsService,
    private readonly sandboxes: SandboxService,
  ) {}

  /** Status for the header badge: starting | ready | error | null (never started). */
  @Get()
  async get(@Param('id', ParseUUIDPipe) id: string) {
    await this.chats.get(id);
    return (await this.sandboxes.state(id)) ?? { status: null, error: null };
  }

  /** Starts (or reattaches to) the chat's sandbox without waiting for it; poll GET for progress. */
  @Post()
  @HttpCode(202)
  async start(@Param('id', ParseUUIDPipe) id: string) {
    await this.chats.get(id);
    this.sandboxes.ensure(id).catch(() => {}); // failures are recorded as status "error"
    return (await this.sandboxes.state(id)) ?? { status: 'starting', error: null };
  }
}
