import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { z } from 'zod';
import { isSupported } from '../agents/catalog.js';
import { ZodPipe } from '../zod.pipe.js';
import { ChatsService } from './chats.service.js';

const CreateChat = z
  .object({ harness: z.string(), model: z.string(), title: z.string().trim().min(1).max(200).optional() })
  .refine((c) => isSupported(c.harness, c.model), { message: 'Unsupported harness/model' });

// Rename, or pick another agent/model (only before the first message; checked by the service).
const UpdateChat = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  harness: z.string().optional(),
  model: z.string().optional(),
});

@Controller('chats')
export class ChatsController {
  constructor(private readonly chats: ChatsService) {}

  @Get()
  list() {
    return this.chats.list();
  }

  @Post()
  create(@Body(new ZodPipe(CreateChat)) body: z.infer<typeof CreateChat>) {
    return this.chats.create(body);
  }

  @Get(':id')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.chats.getWithMessages(id);
  }

  @Patch(':id')
  update(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(UpdateChat)) body: z.infer<typeof UpdateChat>) {
    return this.chats.update(id, body);
  }

  @Delete(':id')
  @HttpCode(204)
  remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.chats.remove(id);
  }
}
