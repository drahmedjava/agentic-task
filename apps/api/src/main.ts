import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module.js';
import { config } from './config.js';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  // Attachments arrive inline as data URLs (the web app caps each file at 10 MB).
  app.useBodyParser('json', { limit: '60mb' });
  app.setGlobalPrefix('api');
  app.enableShutdownHooks();
  // Loopback only: there is no login, so nothing outside this machine may reach the API.
  await app.listen(config.API_PORT, '127.0.0.1');
}

void bootstrap();
