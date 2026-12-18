import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import helmet from 'helmet';

export function configurarAplicacion(app: INestApplication): void {
  const configService = app.get(ConfigService);
  const corsOrigin =
    configService.get<string>('CORS_ORIGIN') ?? 'http://localhost:5173';

  app.use(
    helmet({
      contentSecurityPolicy: false, // Permite cargar los assets de Swagger UI en /api/docs
    }),
  );

  app.enableCors({
    origin: corsOrigin.split(',').map((o) => o.trim()),
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
  });

  app.setGlobalPrefix('api');

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: {
        enableImplicitConversion: false,
      },
    }),
  );

  const swaggerConfig = new DocumentBuilder()
    .setTitle('API Plataforma Integral AlfonCompani')
    .setDescription(
      'Documentación técnica del backend transaccional del Complejo Privado Deportivo y de Eventos AlfonCompani (Mallasilla, La Paz, Bolivia). Moneda: Bs · Zona horaria: America/La_Paz.',
    )
    .setVersion('1.0.0')
    .addBearerAuth(
      {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT',
        description: 'Ingrese el token JWT obtenido en /api/auth/login',
      },
      'bearer',
    )
    .addTag('Sistema', 'Estado operativo de la plataforma')
    .addTag('Autenticación', 'Registro, inicio de sesión JWT, perfil y cierre de sesión')
    .addTag('Usuarios y RBAC', 'Gestión de cuentas, roles y permisos granulares')
    .addTag('Auditoría', 'Consulta de la bitácora inmutable de acciones críticas')
    .addTag('Infraestructura — Espacios', 'Catálogo y administración de tipos de espacio y espacios físicos')
    .addTag('Infraestructura — Tarifas y Cotizador', 'Tarifas dinámicas en Bs y motor de cotización en America/La_Paz')
    .addTag('Infraestructura — Servicios y Combos', 'Servicios adicionales con stock y paquetes combo transaccionales')
    .addTag('Infraestructura — Bloqueos de Mantenimiento', 'Bloqueos operativos con detección de reservas afectadas')
    .addTag('Reservas, Extensiones >00:30 y Pase QR', 'Motor transaccional ACID de reservas, flujo >00:30, pase QR y check-in')
    .addTag('Contratos Privados PDF', 'Generación con PDFKit, descarga protegida y firma formal de contratos (RN-06)')
    .addTag('Finanzas — Turnos de Caja y Arqueo', 'Apertura, control en vivo y cierre de turnos de caja (RN-07)')
    .addTag('Finanzas — Pagos QR y Cobros Presenciales', 'Comprobantes QR multipart, validación y cobros presenciales (RN-05)')
    .addTag('Finanzas — Depósitos de Garantía e Inspección', 'Recepción, acta de inspección de mantenimiento y liquidación de garantías (RN-06)')
    .addTag('Finanzas — Promociones y Cupones', 'Cupones de descuento por porcentaje o monto fijo con control de cupos')
    .addTag('Control — Penalizaciones y Strikes (RN-08)', 'Registro y resolución de NO_SHOW, cancelaciones tardías y restricción 100 % adelanto')
    .build();

  const documento = SwaggerModule.createDocument(app, swaggerConfig);
  SwaggerModule.setup('api/docs', app, documento, {
    customSiteTitle: 'AlfonCompani API — Swagger',
    swaggerOptions: {
      persistAuthorization: true,
    },
  });
}
