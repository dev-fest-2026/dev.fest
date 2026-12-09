import { createWriteStream } from 'node:fs';
import { stripVTControlCharacters } from 'node:util';
import { StandardSchemaValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module.js';

/**
 * Optional local copy of the API's console output (API_LOG_FILE, development only), so a live test
 * can be followed from outside the dev terminal. Same lines as the console (colours removed); no secrets are logged.
 */
function copyOutputTo(file: string | undefined): void {
  if (!file) return;
  const log = createWriteStream(file, { flags: 'a' });
  for (const stream of [process.stdout, process.stderr]) {
    const write = stream.write.bind(stream) as (...args: unknown[]) => boolean;
    stream.write = ((chunk: unknown, ...rest: unknown[]) => {
      log.write(typeof chunk === 'string' ? stripVTControlCharacters(chunk) : (chunk as Buffer));
      return write(chunk, ...rest);
    }) as typeof stream.write;
  }
}

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  // After create: ConfigModule has loaded the .env files into process.env by now.
  copyOutputTo(process.env.API_LOG_FILE);
  // Live frames for /attempts/:id/observe arrive as base64 JSON (about 50–150 KB, plus up to 4
  // earlier keyframes of ~30 KB; the schema caps each frame).
  app.useBodyParser('json', { limit: '3mb' });
  app.setGlobalPrefix('api');
  // Validates @Body({ schema }) / @Param(..., { schema }) with the shared Zod schemas.
  app.useGlobalPipes(new StandardSchemaValidationPipe());
  app.enableCors({
    origin: (process.env.CORS_ORIGIN ?? 'http://localhost:3000').split(',').map((o) => o.trim()),
    credentials: true, // the session cookie
  });
  app.enableShutdownHooks();
  await app.listen(process.env.PORT ?? 4000, '0.0.0.0');
}
await bootstrap();
