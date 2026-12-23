import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  // Number of proxies in front, so the sign-in limit counts real client addresses.
  app.set('trust proxy', Number(process.env.TRUST_PROXY) || false);
  app.enableCors({
    origin: (process.env.CORS_ORIGIN || 'http://localhost:5173').split(',')
  });

  const port = process.env.PORT || '5000';
  await app.listen(port);
  console.log(`Backend running on http://localhost:${port}`);
}
bootstrap();
