import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { filter, interval, map, merge, startWith, Subject, takeUntil, tap, timer } from 'rxjs';
import type { AuthUser } from '../../common/auth-user';

@Injectable()
export class CatalogEvents implements NestInterceptor {
  private readonly changes = new Subject<AuthUser['companyId']>();

  intercept(context: ExecutionContext, next: CallHandler) {
    const req = context.switchToHttp().getRequest<FastifyRequest>();
    if (
      !req.user ||
      !['POST', 'PATCH', 'PUT', 'DELETE'].includes(req.method) ||
      !/^\/(api\/)?(products|categories|units)(\/|$)/.test(req.routeOptions.url ?? '')
    ) {
      return next.handle();
    }
    const { companyId } = req.user;
    return next.handle().pipe(tap(() => this.changes.next(companyId)));
  }

  stream(user: AuthUser) {
    // Send invalidations only. POS reloads prices and local stock under its own session.
    const updates = this.changes.pipe(
      filter((companyId) => companyId === user.companyId),
      map(() => ({ data: 'changed' })),
    );
    const heartbeat = interval(25000).pipe(map(() => ({ type: 'ping', data: 'ok' })));
    return merge(updates, heartbeat).pipe(
      startWith({ data: 'ready' }),
      takeUntil(timer(10 * 60_000)),
    );
  }
}
