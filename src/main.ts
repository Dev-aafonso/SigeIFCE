import 'dotenv/config';

import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { UnauthorizedException, ValidationPipe } from '@nestjs/common';
import type { Request, Response, NextFunction } from 'express';
import { existsSync } from 'node:fs';
import { join } from 'path';

import { AppModule } from './app.module';
import { publicAppUrl } from './common/public-app-url';
import { JwtAuthGuard } from './common/guards/jwt-auth.guard';
import { UserRole } from './generated/prisma/enums';

function normalizeOrigin(value: string | undefined): string | undefined {
  if (!value) return undefined;
  try { return new URL(value).origin; } catch { return undefined; }
}

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  const port = Number(process.env.PORT) || 3000;

  // Helmet: cabeÃƒÂ§alhos de seguranÃƒÂ§a. A polÃƒÂ­tica CSP permite inline legado
  // temporariamente para preservar a SPA; remova unsafe-inline apÃƒÂ³s migrar para nonce/hash.
  app.use(helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        baseUri: ["'self'"],
        objectSrc: ["'none'"],
        frameAncestors: ["'self'"],
        frameSrc: ["'self'", 'https://vlibras.gov.br', 'https://www.vlibras.gov.br'],
        formAction: ["'self'"],
        scriptSrc: ["'self'", "'wasm-unsafe-eval'", 'https://cdn.jsdelivr.net', 'https://unpkg.com', 'https://vlibras.gov.br', 'https://www.vlibras.gov.br'],
        scriptSrcAttr: ["'none'"],
        styleSrc: ["'self'", "'unsafe-inline'", 'https://cdn.jsdelivr.net', 'https://unpkg.com', 'https://fonts.googleapis.com', 'https://vlibras.gov.br', 'https://www.vlibras.gov.br'],
        imgSrc: ["'self'", 'data:', 'blob:', 'https:'],
        fontSrc: ["'self'", 'data:', 'https://cdn.jsdelivr.net', 'https://fonts.gstatic.com', 'https://vlibras.gov.br', 'https://www.vlibras.gov.br'],
        connectSrc: ["'self'", 'https:'],
        workerSrc: ["'self'", 'blob:'],
        upgradeInsecureRequests: process.env.NODE_ENV === 'production' ? [] : null,
      },
    },
    // HSTS sÃƒÂ³ deve ser emitido em implantaÃƒÂ§ÃƒÂ£o HTTPS.
    strictTransportSecurity: process.env.NODE_ENV === 'production' ? undefined : false,
  }));

  app.use(cookieParser());

  const allowedOrigins = new Set<string>();
  for (const raw of (process.env.CORS_ORIGINS || '').split(',')) {
    const origin = normalizeOrigin(raw.trim());
    if (origin) allowedOrigins.add(origin);
  }
  const appOrigin = normalizeOrigin(publicAppUrl());
  if (appOrigin) allowedOrigins.add(appOrigin);
  if (process.env.NODE_ENV !== 'production') {
    allowedOrigins.add(`http://localhost:${port}`);
    allowedOrigins.add(`http://127.0.0.1:${port}`);
    allowedOrigins.add('http://localhost:3000');
    allowedOrigins.add('http://127.0.0.1:3000');
  }

  // CORS com allowlist explÃƒÂ­cita. Origens desconhecidas nÃƒÂ£o recebem permissÃƒÂ£o CORS.
  app.enableCors({
    origin: (origin, callback) => {
      if (!origin) return callback(null, true);
      const normalized = normalizeOrigin(origin);
      return callback(null, Boolean(normalized && allowedOrigins.has(normalized)));
    },
    credentials: true,
    methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With', 'HX-Request', 'HX-Trigger', 'HX-Target'],
    maxAge: 600,
  });

  // ProteÃƒÂ§ÃƒÂ£o CSRF por Fetch Metadata + Origin para mÃƒÂ©todos que alteram estado.
  // RequisiÃƒÂ§ÃƒÂµes nÃƒÂ£o-browser sem Origin/Sec-Fetch-Site continuam compatÃƒÂ­veis.
  app.use((request: Request, response: Response, next: NextFunction) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(request.method.toUpperCase())) return next();

    const originHeader = request.get('origin');
    const origin = normalizeOrigin(originHeader);
    const fetchSite = (request.get('sec-fetch-site') || '').toLowerCase();
    const requestOrigin = normalizeOrigin(`${request.protocol}://${request.get('host') || ''}`);
    const explicitlyTrusted = Boolean(origin && allowedOrigins.has(origin));
    const sameOrigin = Boolean(origin && requestOrigin && origin === requestOrigin);

    if (fetchSite === 'cross-site' && !explicitlyTrusted) {
      return response.status(403).json({ statusCode: 403, message: 'RequisiÃƒÂ§ÃƒÂ£o bloqueada pela proteÃƒÂ§ÃƒÂ£o CSRF.' });
    }
    if (fetchSite && !['same-origin', 'none'].includes(fetchSite) && !explicitlyTrusted && !sameOrigin) {
      return response.status(403).json({ statusCode: 403, message: 'RequisiÃƒÂ§ÃƒÂ£o bloqueada pela proteÃƒÂ§ÃƒÂ£o CSRF.' });
    }
    if (originHeader && !sameOrigin && !explicitlyTrusted) {
      return response.status(403).json({ statusCode: 403, message: 'Origem nÃƒÂ£o autorizada pela proteÃƒÂ§ÃƒÂ£o CSRF.' });
    }
    return next();
  });

  app.useGlobalPipes(new ValidationPipe({
    whitelist: true,
    transform: true,
    forbidNonWhitelisted: true,
  }));

  // Expor somente os diretÃƒÂ³rios pÃƒÂºblicos necessÃƒÂ¡rios. Nunca publicar process.cwd().
  app.useStaticAssets(join(process.cwd(), 'web', 'shared'));
  app.useStaticAssets(join(process.cwd(), 'web'), { prefix: '/web/' });
  const assetsDirectory = join(process.cwd(), 'assets');
  if (existsSync(assetsDirectory)) app.useStaticAssets(assetsDirectory, { prefix: '/assets/' });

  // A pÃƒÂ¡gina inicial ÃƒÂ© entregue explicitamente, sem expor package.json, src/, .env,
  // prisma/, storage/ ou backups por meio de um diretÃƒÂ³rio estÃƒÂ¡tico amplo.
  const expressApp = app.getHttpAdapter().getInstance();
  const sendIndex = (_request: Request, response: Response, next: NextFunction) => {
    response.sendFile(join(process.cwd(), 'index.html'), (error?: Error) => {
      if (error) next(error);
    });
  };
  expressApp.get('/', sendIndex);
  expressApp.get('/index.html', sendIndex);
  expressApp.get('/manifest.json', (_request: Request, response: Response) => {
    response.sendFile(join(process.cwd(), 'manifest.json'));
  });
  // Only explicit frontend routes; JSON APIs, assets and 404s keep their behavior.
  expressApp.get(['/entrar', '/cadastro', '/escolher-perfil', '/eventos'], sendIndex);
  const session = app.get(JwtAuthGuard);
  const protectPage = (roles?: readonly UserRole[]) => async (request: Request, response: Response, next: NextFunction) => {
    response.set('Cache-Control', 'private, no-store');
    try {
      const user = await session.authenticateRequest(request);
      if (roles && !roles.includes(user.role)) response.status(403);
      return sendIndex(request, response, next);
    } catch (error) {
      if (error instanceof UnauthorizedException) return response.redirect('/entrar');
      return next(error);
    }
  };
  const accountPages = ['perfil', 'instituicao', 'seguranca', 'notificacoes', 'aparencia', 'sobre'];
  expressApp.get([
    '/painel', '/registrations', '/inscricoes', '/certificados', '/configuracoes',
    ...accountPages.map(section => `/configuracoes/${section}`),
  ], protectPage());
  expressApp.get(['/participantes', '/relatorios'], protectPage([UserRole.ADMIN, UserRole.ORGANIZADOR, UserRole.PROFESSOR]));
  expressApp.get(['/usuarios', '/configuracoes/auditoria'], protectPage([UserRole.ADMIN]));
  expressApp.get('/validar-certificado', (_request: Request, response: Response) => {
    response.sendFile(join(process.cwd(), 'web', 'certificate-validation.html'));
  });
  expressApp.get('/recuperar-senha', (_request: Request, response: Response) => {
    response.set({ 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
    response.sendFile(join(process.cwd(), 'web', 'password-recovery.html'));
  });
  expressApp.get('/confirmar-email', (_request: Request, response: Response) => {
    response.set({ 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
    response.sendFile(join(process.cwd(), 'web', 'email-confirmation.html'));
  });

  // Endpoint publico de liveness para o Render, sem expor detalhes internos.
  expressApp.get('/health', (_request: Request, response: Response) => {
    response.set('Cache-Control', 'no-store').status(200).json({ status: 'ok' });
  });

  await app.listen(port, '0.0.0.0');
  console.log(`SIGE IFCE executando em http://localhost:${port}`);
}

bootstrap();
