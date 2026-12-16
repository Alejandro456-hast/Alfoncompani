import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { configurarAplicacion } from './app.config';
import { AppModule } from './app.module';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  configurarAplicacion(app);

  const configService = app.get(ConfigService);
  const puerto = Number(configService.get('PORT') ?? 3000);

  await app.listen(puerto);

  const logger = new Logger('Bootstrap');
  logger.log(`API AlfonCompani escuchando en http://localhost:${puerto}/api`);
  logger.log(`Documentación Swagger en http://localhost:${puerto}/api/docs`);
}

void bootstrap();
