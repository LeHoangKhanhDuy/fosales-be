import { checkQuota } from '../../common/plan-quota';
import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { AuthUser } from '../../common/auth-user';
import { normalizePhone } from '../../common/utils/mask';
import { hashPassword } from '../../common/security/password';
import { Errors } from '../../common/errors';
import { PrismaService } from '../../prisma/prisma.service';
import { SessionCacheService } from '../auth/session-cache.service';
import {
  CreateStoreDto,
  StaffCreateDto,
  StaffUpdateDto,
  EditStoreDto,
} from './dto/store-administration.dto';

const storeSelect = {
  id: true,
  code: true,
  name: true,
  address: true,
  phone: true,
  status: true,
} as const;
const staffSelect = {
  id: true,
  username: true,
  name: true,
  phone: true,
  role: true,
  storeId: true,
} as const;

@Injectable()
export class StoreAdministrationService {
  constructor(
    private readonly db: PrismaService,
    private readonly sessions: SessionCacheService,
  ) {}

  list(actor: AuthUser) {
    return this.db.store.findMany({
      where:
        actor.role === 'admin' ? { companyId: actor.companyId ?? null } : { id: actor.storeId },
      select: storeSelect,
      orderBy: { code: 'asc' },
    });
  }

  private async assertStore(actor: AuthUser, id: string) {
    if (
      !(await this.db.store.findFirst({
        where: { id, companyId: actor.companyId ?? null },
        select: { id: true },
      }))
    )
      throw Errors.forbidden();
  }

  async createStore(actor: AuthUser, dto: CreateStoreDto) {
    const { companyId } = actor;
    if (!companyId) throw Errors.forbidden();
    const { name, code, address, phone, password } = dto;
    const username = dto.username.toLowerCase();
    const loginPhone = normalizePhone(username);
    const passwordHash = await hashPassword(password);
    try {
      const store = await this.db.$transaction(async (tx) => {
        const conflict = await tx.user.findFirst({
          where: {
            OR: [
              { username },
              { phone },
              { username: phone },
              ...(loginPhone ? [{ phone: loginPhone }] : []),
            ],
          },
          select: { username: true, phone: true },
        });
        if (conflict) {
          const taken = conflict.username === username || conflict.phone === loginPhone;
          throw new ConflictException(
            taken ? 'Tên đăng nhập đã được sử dụng' : 'Số điện thoại đã được sử dụng',
          );
        }
        await checkQuota(tx, companyId, 'storeLimit');
        const created = await tx.store.create({
          data: { name, code, address, phone, companyId },
          select: storeSelect,
        });
        await checkQuota(tx, companyId, 'staffLimit');
        await tx.user.create({
          data: { name, username, phone, passwordHash, role: 'manager', storeId: created.id },
        });
        if (!actor.storeId) {
          await tx.user.update({
            where: { id: actor.id, storeId: null, managedCompany: { id: companyId } },
            data: { storeId: created.id },
          });
        }
        return created;
      });
      if (!actor.storeId) this.sessions.invalidateUser(actor.id);
      return store;
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002')
        throw new ConflictException(
          'Mã cửa hàng, tên đăng nhập hoặc số điện thoại đã được sử dụng',
        );
      throw e;
    }
  }

  async editStore(actor: AuthUser, { manager, ...data }: EditStoreDto, id: string) {
    const passwordHash = manager?.newPassword ? await hashPassword(manager.newPassword) : undefined;
    try {
      const result = await this.db.$transaction(async (tx) => {
        const store = await tx.store.update({
          where: { id, companyId: actor.companyId ?? null },
          data,
          select: storeSelect,
        });
        if (manager) {
          const conflict = await tx.user.findFirst({
            where: { username: manager.phone, id: { not: manager.id } },
            select: { id: true },
          });
          if (conflict) throw Errors.phoneTaken();
          await this.changeAccount(
            tx,
            manager.id,
            { storeId: id, role: 'manager' },
            { name: manager.name, phone: manager.phone },
            passwordHash,
          );
        }
        return store;
      });
      if (manager && passwordHash) this.sessions.invalidateUser(manager.id);
      return result;
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError) {
        if (e.code === 'P2002')
          throw new ConflictException('Mã cửa hàng hoặc số điện thoại đã tồn tại');
        if (e.code === 'P2025') throw new NotFoundException('Không tìm thấy cửa hàng');
      }
      throw e;
    }
  }

  private staffScope(actor: AuthUser, storeId?: string): Prisma.UserWhereInput {
    if (actor.role === 'manager' && storeId === actor.storeId) return { storeId, role: 'cashier' };
    if (actor.role === 'admin' && (storeId || actor.companyId))
      return {
        storeId,
        store: { companyId: actor.companyId ?? null },
        role: { in: ['cashier', 'manager'] },
      };
    throw Errors.forbidden();
  }

  staff(actor: AuthUser, storeId?: string) {
    return this.db.user.findMany({
      where: this.staffScope(actor, storeId),
      select: staffSelect,
      orderBy: { username: 'asc' },
    });
  }

  async createStaff(actor: AuthUser, storeId: string, { name, phone, password }: StaffCreateDto) {
    await this.assertStore(actor, storeId);
    const passwordHash = await hashPassword(password);
    const prefix = new Intl.DateTimeFormat('sv-SE', {
      timeZone: 'Asia/Ho_Chi_Minh',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    })
      .format(new Date())
      .replace(/-/g, '');
    const digits = 3;
    try {
      return await this.db.$transaction(async (tx) => {
        // All stores share the unique username namespace. Serialize allocation per prefix.
        await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtext(${prefix})::bigint)`;
        const [last] = await tx.$queryRaw<{ username: string }[]>`
          SELECT username FROM users WHERE username ~ ${'^' + prefix + '[0-9]{' + digits + '}$'}
          ORDER BY username DESC LIMIT 1
        `;
        const sequence = last ? Number(last.username.slice(prefix.length)) + 1 : 1;
        if (sequence >= 10 ** digits)
          throw new ConflictException('Đã hết số thứ tự tài khoản cho tiền tố này');
        const username = prefix + String(sequence).padStart(digits, '0');
        await checkQuota(tx, actor.companyId, 'staffLimit');
        return tx.user.create({
          data: { name, phone, role: 'cashier', storeId, username, passwordHash },
          select: staffSelect,
        });
      });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError) {
        if (e.code === 'P2002') throw Errors.phoneTaken();
        if (e.code === 'P2003') throw new NotFoundException('Không tìm thấy cửa hàng');
      }
      throw e;
    }
  }

  async updateStaff(actor: AuthUser, storeId: string, id: string, dto: StaffUpdateDto) {
    if (dto.storeId) await this.assertStore(actor, dto.storeId);
    const scope = this.staffScope(actor, storeId);
    const { newPassword, ...fields } = dto;
    const assignment = !!newPassword || dto.storeId !== undefined;
    if (assignment && actor.role !== 'admin') throw Errors.forbidden();
    if (Object.values(dto).every((v) => v === undefined)) throw Errors.emptyUpdate();
    const passwordHash = newPassword ? await hashPassword(newPassword) : undefined;
    try {
      const result = await this.db.$transaction((tx) =>
        this.changeAccount(tx, id, scope, fields, passwordHash),
      );
      if (assignment) this.sessions.invalidateUser(id);
      return result;
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError) {
        if (e.code === 'P2002') throw Errors.phoneTaken();
        if (e.code === 'P2003') throw new NotFoundException('Không tìm thấy cửa hàng đích');
      }
      throw e;
    }
  }
  private async changeAccount(
    tx: Prisma.TransactionClient,
    id: string,
    scope: Prisma.UserWhereInput,
    fields: Omit<StaffUpdateDto, 'newPassword'>,
    passwordHash?: string,
  ) {
    const now = new Date();
    const changed = await tx.user.updateMany({
      where: { id, ...scope, ...(fields.storeId && { role: 'cashier' }) },
      data: {
        ...fields,
        ...(passwordHash && {
          passwordHash,
          passwordChangedAt: now,
          failedLoginCount: 0,
          lockedUntil: null,
        }),
      },
    });
    if (!changed.count) throw new NotFoundException('Không tìm thấy tài khoản trong cửa hàng');
    if (passwordHash || fields.phone)
      await tx.passwordResetOtp.updateMany({
        where: { userId: id, usedAt: null },
        data: { usedAt: now },
      });
    if (passwordHash || fields.storeId)
      await tx.session.updateMany({
        where: { userId: id, revokedAt: null },
        data: { revokedAt: now },
      });
    return tx.user.findUniqueOrThrow({ where: { id }, select: staffSelect });
  }
}
