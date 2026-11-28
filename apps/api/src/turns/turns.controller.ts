import { Body, Controller, Param, ParseUUIDPipe, Post, Res } from '@nestjs/common';
import { pipeUIMessageStreamToResponse, type UIMessage } from 'ai';
import type { Response } from 'express';
import { z } from 'zod';
import { ZodPipe } from '../zod.pipe.js';
import { TurnsService } from './turns.service.js';

// The client sends only the new user message; history is loaded from the database.
const SendMessage = z.object({
  message: z.object({
    id: z.string().min(1),
    role: z.literal('user'),
    parts: z.array(z.object({ type: z.string() }).passthrough()).min(1),
  }),
});

@Controller('chats/:id/messages')
export class TurnsController {
  constructor(private readonly turns: TurnsService) {}

  @Post()
  async send(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(SendMessage)) body: z.infer<typeof SendMessage>,
    @Res() res: Response,
  ) {
    const stream = await this.turns.start(id, body.message as UIMessage);
    await pipeUIMessageStreamToResponse({ response: res, stream });
  }
}
