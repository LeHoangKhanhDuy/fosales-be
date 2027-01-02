import { checkAccess, hasQr } from '../plan-access';
import '@fastify/cookie';
import '../auth-user';
import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { FastifyRequest } from 'fastify';
import { SessionCacheService } from '../../modules/auth/session-cache.service';
import { TokensService } from '../../modules/auth/tokens.service';
import { ACCESS_COOKIE, IS_PUBLIC_KEY } from '../constants';
import { companyScope } from '../company-access';
import { PrismaService } from '../../prisma/prisma.service';
import { Errors } from '../errors';

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly db: PrismaService,
    private readonly reflector: Reflector,
    private readonly tokens: TokensService,
    private readonly sessions: SessionCacheService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (context.getType() !== 'http') return true;
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const req = context.switchToHttp().getRequest<FastifyRequest>();
    const token = req.cookies[ACCESS_COOKIE];
    if (!token) throw Errors.unauthenticated();

    const payload = await this.tokens.verifyAccess(token);
    if (!payload) throw Errors.unauthenticated();

    const state = await this.sessions.get(payload.sid);
    const valid =
      state?.active && state.userId === payload.sub && payload.iat >= state.passwordChangedAtSec;
    if (!state || !valid) throw Errors.sessionExpired();

    const platform = state.role === 'super_admin';
    if (platform && !/^\/(api\/)?(auth|platform)(\/|$)/.test(req.routeOptions.url ?? ''))
      throw Errors.forbidden();
    const scope = platform ? null : await companyScope(this.db, state.storeId, state.userId);
    if (
      !platform &&
      !state.storeId &&
      !/^\/(api\/)?(auth\/|stores$|(products|categories|units|uploads)(\/|$))/.test(
        req.routeOptions.url ?? '',
      )
    )
      throw Errors.forbidden();
    const disabledFeatures = scope?.servicePlan.disabledFeatures ?? [];
    if (
      !hasQr(scope?.servicePlan.paymentMethods) &&
      /\/payments\/banks$/.test(req.routeOptions.url ?? '')
    )
      throw Errors.forbidden();
    checkAccess(disabledFeatures, req.routeOptions.url ?? '', req.method, req.body, req.query);
    req.user = {
      id: payload.sub,
      role: state.role,
      storeId: state.storeId ?? '',
      companyId: scope?.id ?? null,
      disabledFeatures,
      sid: payload.sid,
    };
    return true;
  }
}
