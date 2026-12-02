import { HttpException, Injectable, Logger, NestInterceptor, ExecutionContext, CallHandler } from '@nestjs/common';
import type { Request, Response } from 'express';
import { Observable, catchError, concatMap, defer, throwError } from 'rxjs';
import { AuditService, AdministrativeAuditRecord } from '../../modules/audit/audit.service';

type AuditRequest = Request & {
  user?: { sub?: string; id?: string; role?: string };
  route?: { path?: unknown };
};

type Target = { parameter?: string; created?: boolean; certificate?: boolean };

// The route is always the server's matched template, never the actual URL.
// Only known administrative operations are persisted. IDs are extracted from
// explicitly identified route parameters or the known response ID field.
const administrativeRoutes: Readonly<Record<string, Target>> = Object.freeze({
  'POST /events': { created: true },
  'PATCH /events/:id': { parameter: 'id' },
  'POST /events/:id/publish': { parameter: 'id' },
  'POST /events/:id/cancel': { parameter: 'id' },
  'DELETE /events/:id': { parameter: 'id' },
  'POST /events/:id/close': { parameter: 'id' },
  'POST /events/:id/cover': { parameter: 'id' },
  'POST /events/:eventId/actions': { parameter: 'eventId', created: true },
  'PATCH /actions/:id': { parameter: 'id' },
  'POST /actions/:id/cancel': { parameter: 'id' },
  'POST /actions/:id/close': { parameter: 'id' },
  'PATCH /users/:id/role': { parameter: 'id' },
  'PATCH /users/:id/status': { parameter: 'id' },
  'DELETE /users/:id': { parameter: 'id' },
  'POST /presences': { created: true },
  'POST /certificates/registrations/:registrationId/issue': { parameter: 'registrationId', certificate: true },
  'POST /certificates/events/:eventId/issue': { parameter: 'eventId', certificate: true },
  'POST /reports/scans': { created: true },
});

const otherKnownRoutes = new Set([
  'POST /auth/logout', 'POST /auth/password-change/request', 'PATCH /users/me',
  'POST /users/me/email-change', 'POST /users/me/email-change/confirm',
  'POST /registrations/actions/:actionId', 'DELETE /registrations/actions/:actionId',
  'PATCH /notifications/:key/read', 'PATCH /notifications/read', 'POST /reports/scans/read', 'POST /reports/scans/organize',
  'POST /reports/scans/pdf',
]);
const administrativeRoles = new Set(['ADMIN', 'ORGANIZADOR', 'PROFESSOR']);
const knownRoles = new Set([...administrativeRoles, 'ALUNO']);
const mutationMethods = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

function safeId(value: unknown): string | null {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(value) ? value : null;
}

function readId(value: unknown): string | null {
  return value && typeof value === 'object' && 'id' in value ? safeId(value.id) : null;
}

function getTargetId(target: Target, request: AuditRequest, result?: unknown): string | null {
  const param = target.parameter ? safeId(request.params?.[target.parameter]) : null;
  if (target.certificate) {
    const certificate = result && typeof result === 'object' && 'certificate' in result ? result.certificate : null;
    return readId(certificate) ?? param;
  }
  return (target.created ? readId(result) : null) ?? param;
}

@Injectable()
export class SecurityAuditInterceptor implements NestInterceptor {
  private readonly logger = new Logger('SecurityAudit');

  constructor(private readonly audit: AuditService) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const http = context.switchToHttp();
    const request = http.getRequest<AuditRequest>();
    const response = http.getResponse<Response>();
    const method = request.method.toUpperCase();
    if (!mutationMethods.has(method)) return next.handle();

    const template = typeof request.route?.path === 'string' ? `${request.baseUrl || ''}${request.route.path}` : '';
    if (method === 'POST' && ['/auth/login', '/auth/register'].includes(template)) return next.handle();
    const key = `${method} ${template}`;
    const target = administrativeRoutes[key];
    const route = target || otherKnownRoutes.has(key) ? template : '/(operação não catalogada)';
    const actorId = safeId(request.user?.sub ?? request.user?.id);
    const role = request.user?.role;
    const actorRole = typeof role === 'string' && knownRoles.has(role) ? role : null;
    const persistent = Boolean(target && actorId && actorRole && administrativeRoles.has(actorRole));
    const started = Date.now();
    let recorded = false;

    const record = async (statusCode: number, result?: unknown) => {
      if (recorded) return;
      recorded = true;
      const entry: AdministrativeAuditRecord = {
        actorId, actorRole, method, route,
        targetId: target ? getTargetId(target, request, result) : null,
        outcome: statusCode >= 400 ? 'failure' : 'success',
        statusCode,
        durationMs: Math.max(0, Date.now() - started),
        createdAt: new Date(),
      };
      // No bodies, cookies, headers, query strings, errors or response content
      // enter the audit event. Keep the existing operational log as a fallback.
      this.logger.log(JSON.stringify({ event: 'critical_operation', ...entry }));
      if (!persistent) return;
      try {
        await this.audit.record(entry);
      } catch {
        // The domain transaction may already be committed. Do not report a
        // false business failure or leak database error details to the client.
        this.logger.error('Não foi possível persistir um registro de auditoria administrativa.');
      }
    };

    return next.handle().pipe(
      concatMap(result => defer(async () => {
        await record(response.statusCode, result);
        return result;
      })),
      catchError((error: unknown) => defer(async () => {
        await record(error instanceof HttpException ? error.getStatus() : 500);
        return error;
      }).pipe(concatMap(original => throwError(() => original)))),
    );
  }
}
