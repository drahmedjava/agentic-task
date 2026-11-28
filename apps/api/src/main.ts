import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import { config } from './config.js';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  app.setGlobalPrefix('api');
  app.enableShutdownHooks();
  // Loopback only: there is no login, so nothing outside this machine may reach the API.
  await app.listen(config.API_PORT, '127.0.0.1');
}

void bootstrap();
