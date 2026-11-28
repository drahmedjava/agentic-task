import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { z } from 'zod';
import { isSupported } from '../agents/catalog.js';
import { ZodPipe } from '../zod.pipe.js';
import { ChatsService } from './chats.service.js';

const CreateChat = z
  .object({ harness: z.string(), model: z.string(), title: z.string().trim().min(1).max(200).optional() })
  .refine((c) => isSupported(c.harness, c.model), { message: 'Unsupported harness/model' });

const RenameChat = z.object({ title: z.string().trim().min(1).max(200) });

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
  rename(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(RenameChat)) body: z.infer<typeof RenameChat>) {
    return this.chats.rename(id, body.title);
  }

  @Delete(':id')
  @HttpCode(204)
  remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.chats.remove(id);
  }
}
