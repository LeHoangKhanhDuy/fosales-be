import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import { AsyncLocalStorage } from 'node:async_hooks';
import type { FastifyRequest } from 'fastify';
import { Observable } from 'rxjs';

export const tenant = new AsyncLocalStorage<string>();

@Injectable()
export class TenantInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler) {
    const req = context.switchToHttp().getRequest<FastifyRequest>();
    const id = req.user?.companyId;
    if (!id || /^\/(api\/)?(auth|profile|stores)(\/|$)/.test(req.routeOptions.url ?? ''))
      return next.handle();
    return new Observable((observer) => tenant.run(id, () => next.handle().subscribe(observer)));
  }
}
