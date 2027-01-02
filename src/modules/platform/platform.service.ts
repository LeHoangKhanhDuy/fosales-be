import { checkQuota } from '../../common/plan-quota';
import { SessionCacheService } from '../auth/session-cache.service';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { normalizePhone } from '../../common/utils/mask';
import { hashPassword } from '../../common/security/password';
import { PrismaService } from '../../prisma/prisma.service';
import { provision } from '../../prisma/tenant-schema';
import { period, requireActivePlan } from './plans.service';
import { CompanyDto, CompanyUpdateDto, BranchDto } from './platform.dto';

const branchFields = {
  id: true,
  companyId: true,
  name: true,
  code: true,
  address: true,
  status: true,
} as const;

@Injectable()
export class PlatformService {
  constructor(
    private readonly db: PrismaService,
    private readonly cache: SessionCacheService,
  ) {}

  async list() {
    const companies = await this.db.company.findMany({
      orderBy: { name: 'asc' },
      omit: { logo: true },
      include: {
        adminUser: { select: { username: true, phone: true } },
        stores: { select: branchFields, orderBy: { code: 'asc' } },
      },
    });
    return companies.flatMap(({ stores, startDate, expires, ...company }) => [
      {
        ...company,
        kind: 'company',
        startDate: startDate?.toISOString().slice(0, 10) ?? null,
        expires: expires.toISOString().slice(0, 10),
      },
      ...stores.map(({ status, ...store }) => ({
        ...store,
        kind: 'branch',
        active: status === 'active',
        address: store.address ?? '',
      })),
    ]);
  }

  private async write(action: (tx: Prisma.TransactionClient) => Promise<{ id: string }>) {
    try {
      return await this.db.$transaction(action, { timeout: 15000 });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError) {
        if (e.code === 'P2002')
          throw new ConflictException(
            'Email, mã cửa hàng, tên đăng nhập hoặc số điện thoại đã được sử dụng',
          );
        if (e.code === 'P2025' || e.code === 'P2003')
          throw new NotFoundException('Không tìm thấy công ty hoặc cửa hàng');
      }
      throw e;
    }
  }

  async logo(id: string) {
    const record = await this.db.company.findUnique({ where: { id }, select: { logo: true } });
    if (!record?.logo) throw new NotFoundException('Không có logo công ty');
    return record.logo;
  }

  async company(
    { removeLogo, username, phone, password, newPassword, ...input }: CompanyDto | CompanyUpdateDto,
    id?: string,
    logo?: Uint8Array<ArrayBuffer>,
  ) {
    if (newPassword && (!id || username || password))
      throw new BadRequestException('Chỉ đặt lại mật khẩu cho quản trị viên hiện có');
    if (removeLogo && logo) throw new BadRequestException('Không thể vừa xóa vừa thay logo');
    if (!id && !(username && phone && password))
      throw new BadRequestException('Cần tài khoản quản trị công ty');
    const image = logo
      ? { logo, logoVersion: randomUUID() }
      : removeLogo
        ? { logo: null, logoVersion: null }
        : {};
    const data = {
      name: input.name,
      active: input.active,
      ...image,
      ...(id && (input.startDate !== undefined || input.expires !== undefined)
        ? period(input.startDate, input.expires)
        : {}),
      email: input.email.toLowerCase(),
    };
    const secret = newPassword ?? password;
    const passwordHash = secret ? await hashPassword(secret) : undefined;
    let resetUserId: string | undefined;
    const result = await this.write(async (tx) => {
      if (id && !username && (phone || newPassword)) {
        const company = await tx.company.findUniqueOrThrow({
          where: { id },
          select: { adminUserId: true },
        });
        if (!company.adminUserId) throw new BadRequestException('Công ty chưa có quản trị viên');
        const userId = company.adminUserId;
        const now = new Date();
        if (phone) {
          const conflict = await tx.user.findUnique({
            where: { username: phone },
            select: { id: true },
          });
          if (conflict && conflict.id !== userId)
            throw new ConflictException('Số điện thoại đã được sử dụng làm tên đăng nhập');
          await tx.user.update({
            where: { id: userId, role: 'admin', managedCompany: { id } },
            data: { phone },
          });
        }
        if (newPassword && passwordHash) {
          await tx.user.update({
            where: { id: userId, role: 'admin', managedCompany: { id } },
            data: { passwordHash, passwordChangedAt: now, failedLoginCount: 0, lockedUntil: null },
          });
          await tx.session.updateMany({
            where: { userId, revokedAt: null },
            data: { revokedAt: now },
          });
        }
        await tx.passwordResetOtp.updateMany({
          where: { userId, usedAt: null },
          data: { usedAt: now },
        });
        if (newPassword) {
          await tx.auditLog.create({
            data: { action: 'PASSWORD_RESET', userId, meta: { source: 'platform', companyId: id } },
          });
          resetUserId = userId;
        }
      }
      let adminUserId: string | undefined;
      if (username && phone && passwordHash) {
        const loginPhone = normalizePhone(username);
        const conflict = await tx.user.findFirst({
          where: { OR: [{ username: phone }, ...(loginPhone ? [{ phone: loginPhone }] : [])] },
          select: { id: true },
        });
        if (conflict)
          throw new ConflictException('Tên đăng nhập hoặc số điện thoại đã được sử dụng');
        const admin = await tx.user.create({
          data: {
            name: input.name,
            username: username.toLowerCase(),
            phone,
            passwordHash,
            role: 'admin',
          },
          select: { id: true },
        });
        if (id) {
          const linked = await tx.company.updateMany({
            where: { id, adminUserId: null },
            data: { adminUserId: admin.id },
          });
          if (!linked.count) throw new ConflictException('Công ty đã có quản trị viên');
        } else {
          adminUserId = admin.id;
        }
      }
      if (id)
        return tx.company.update({ where: { id }, data, select: { id: true, logoVersion: true } });
      if (!('plan' in input)) throw new BadRequestException('Vui lòng chọn gói dịch vụ');
      const dates = period(input.startDate, input.expires);
      await requireActivePlan(tx, input.plan, dates.expires);
      const row = await tx.company.create({
        data: { ...data, adminUserId, plan: input.plan, ...dates },
        select: { id: true, logoVersion: true },
      });
      await provision(tx, row.id);
      return row;
    });
    if (resetUserId) this.cache.invalidateUser(resetUserId);
    return result;
  }

  async branch(input: BranchDto, id?: string) {
    const { name, code, address, active, companyId } = input;
    const data = {
      name,
      code,
      address,
      status: active ? ('active' as const) : ('inactive' as const),
    };
    return this.write(async (tx) => {
      if (id) return tx.store.update({ where: { id, companyId }, data, select: { id: true } });
      await checkQuota(tx, companyId, 'storeLimit');
      const store = await tx.store.create({ data: { ...data, companyId }, select: { id: true } });
      await tx.user.updateMany({
        where: { managedCompany: { id: companyId }, role: 'admin', storeId: null },
        data: { storeId: store.id },
      });
      return store;
    });
  }
}
