import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { AuthUser } from '../../common/auth-user';
import { hashPassword } from '../../common/security/password';
import { Errors } from '../../common/errors';
import { PrismaService } from '../../prisma/prisma.service';
import { SessionCacheService } from '../auth/session-cache.service';
import { StaffCreateDto, StaffUpdateDto, StoreIdentityDto } from './dto/store-administration.dto';

const storeSelect = { id: true, code: true, name: true } as const;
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

  async saveStore(actor: AuthUser, data: StoreIdentityDto, id?: string) {
    try {
      if (!id && !actor.storeId && actor.companyId) {
        const companyId = actor.companyId;
        const store = await this.db.$transaction(async (tx) => {
          const created = await tx.store.create({
            data: { ...data, companyId: actor.companyId },
            select: storeSelect,
          });
          await tx.user.updateMany({
            where: { id: actor.id, storeId: null, managedCompany: { id: companyId } },
            data: { storeId: created.id },
          });
          return created;
        });
        this.sessions.invalidateUser(actor.id);
        return store;
      }
      return id
        ? await this.db.store.update({
            where: { id, companyId: actor.companyId ?? null },
            data,
            select: storeSelect,
          })
        : await this.db.store.create({
            data: { ...data, companyId: actor.companyId ?? null },
            select: storeSelect,
          });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError) {
        if (e.code === 'P2002') throw new ConflictException('Mã cửa hàng đã tồn tại');
        if (e.code === 'P2025') throw new NotFoundException('Không tìm thấy cửa hàng');
      }
      throw e;
    }
  }

  private staffScope(actor: AuthUser, storeId: string): Prisma.UserWhereInput {
    if (actor.role === 'manager' && storeId === actor.storeId) return { storeId, role: 'cashier' };
    if (actor.role === 'admin')
      return {
        storeId,
        store: { companyId: actor.companyId ?? null },
        role: { in: ['cashier', 'manager'] },
      };
    throw Errors.forbidden();
  }

  staff(actor: AuthUser, storeId: string) {
    return this.db.user.findMany({
      where: this.staffScope(actor, storeId),
      select: staffSelect,
      orderBy: { username: 'asc' },
    });
  }

  async createStaff(
    actor: AuthUser,
    storeId: string,
    { name, phone, role, password }: StaffCreateDto,
  ) {
    await this.assertStore(actor, storeId);
    const passwordHash = await hashPassword(password);
    const prefix =
      role === 'manager'
        ? 'store'
        : new Intl.DateTimeFormat('sv-SE', {
            timeZone: 'Asia/Ho_Chi_Minh',
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
          })
            .format(new Date())
            .replace(/-/g, '');
    const digits = role === 'manager' ? 4 : 3;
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
        return tx.user.create({
          data: { name, phone, role, storeId, username, passwordHash },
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
    const assignment = dto.storeId !== undefined || dto.role !== undefined;
    if (assignment && actor.role !== 'admin') throw Errors.forbidden();
    if (Object.values(dto).every((v) => v === undefined)) throw Errors.emptyUpdate();
    try {
      const result = await this.db.$transaction(async (tx) => {
        const changed = await tx.user.updateMany({ where: { id, ...scope }, data: dto });
        if (!changed.count) throw new NotFoundException('Không tìm thấy nhân viên trong cửa hàng');
        if (assignment) {
          await tx.session.updateMany({
            where: { userId: id, revokedAt: null },
            data: { revokedAt: new Date() },
          });
        }
        return tx.user.findUniqueOrThrow({ where: { id }, select: staffSelect });
      });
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
}
