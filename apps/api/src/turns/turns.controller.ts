import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Res } from '@nestjs/common';
import { pipeUIMessageStreamToResponse, UI_MESSAGE_STREAM_HEADERS, type UIMessage } from 'ai';
import type { Response } from 'express';
import { z } from 'zod';
import { ChatsService } from '../chats/chats.service.js';
import { ZodPipe } from '../zod.pipe.js';
import { ResumableStreams } from './resumable-streams.js';
import { TurnsService } from './turns.service.js';

// The client sends only the newest message; history is loaded from the database. That is
// a new user message, or the last assistant message carrying the answer to a question.
const SendMessage = z.object({
  message: z.object({
    id: z.string().min(1),
    role: z.enum(['user', 'assistant']),
    parts: z.array(z.object({ type: z.string() }).passthrough()).min(1),
  }),
});

@Controller('chats/:id')
export class TurnsController {
  constructor(
    private readonly turns: TurnsService,
    private readonly streams: ResumableStreams,
    private readonly chats: ChatsService,
  ) {}

  /**
   * The chat's saved messages. If an answer has just finished streaming but is still
   * being saved, waits for it: a page loaded in that moment would otherwise get neither
   * the saved answer nor a stream to resume.
   */
  @Get('messages')
  async messages(@Param('id', ParseUUIDPipe) id: string) {
    await this.chats.get(id);
    if (await this.streams.isFinishing(id)) await this.turns.saved(id);
    return this.chats.messages(id);
  }

  @Post('messages')
  async send(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(SendMessage)) body: z.infer<typeof SendMessage>,
    @Res() res: Response,
  ) {
    const stream = await this.turns.start(id, body.message as UIMessage);
    await pipeUIMessageStreamToResponse({
      response: res,
      stream,
      // A copy of the SSE stream goes to Redis. It keeps the turn running if this
      // client disconnects (refresh), and lets the next page load resume it.
      consumeSseStream: ({ stream: sse }) => this.streams.publish(id, sse),
    });
  }

  /** The Stop button. useChat's own stop() only disconnects; the turn would keep running. */
  @Post('stop')
  @HttpCode(204)
  stop(@Param('id', ParseUUIDPipe) id: string) {
    this.turns.stop(id);
  }

  /** useChat calls this on mount (resume: true): 204 when no answer is streaming. */
  @Get('stream')
  async resume(@Param('id', ParseUUIDPipe) id: string, @Res() res: Response) {
    const stream = await this.streams.resume(id);
    if (!stream) return res.status(204).end();

    res.writeHead(200, UI_MESSAGE_STREAM_HEADERS);
    const reader = stream.getReader();
    res.on('close', () => void reader.cancel());
    for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) res.write(chunk.value);
    res.end();
  }
}
