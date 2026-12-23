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
import { CompanyDto, CompanyUpdateDto, NewBranchDto } from './platform.dto';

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
  constructor(private readonly db: PrismaService) {}

  async list() {
    const companies = await this.db.company.findMany({
      orderBy: { name: 'asc' },
      omit: { logo: true },
      include: { stores: { select: branchFields, orderBy: { code: 'asc' } } },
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

  company(
    { removeLogo, ...input }: CompanyDto | CompanyUpdateDto,
    id?: string,
    logo?: Uint8Array<ArrayBuffer>,
  ) {
    if (removeLogo && logo) throw new BadRequestException('Không thể vừa xóa vừa thay logo');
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
    return this.write(async (tx) => {
      if (id)
        return tx.company.update({ where: { id }, data, select: { id: true, logoVersion: true } });
      if (!('plan' in input)) throw new BadRequestException('Vui lòng chọn gói dịch vụ');
      const dates = period(input.startDate, input.expires);
      await requireActivePlan(tx, input.plan, dates.expires);
      const row = await tx.company.create({
        data: { ...data, plan: input.plan, ...dates },
        select: { id: true, logoVersion: true },
      });
      await provision(tx, row.id);
      return row;
    });
  }

  async branch(input: NewBranchDto, id?: string) {
    const { name, code, address, active, companyId, username, phone, password } = input;
    const data = {
      name,
      code,
      address,
      status: active ? ('active' as const) : ('inactive' as const),
    };
    const passwordHash = password ? await hashPassword(password) : undefined;
    return this.write(async (tx) => {
      if (id) return tx.store.update({ where: { id, companyId }, data, select: { id: true } });
      await tx.$queryRaw`SELECT id FROM companies WHERE id=${companyId}::uuid FOR UPDATE`;
      const first = !(await tx.store.count({ where: { companyId } }));
      if (first && !(username && phone && passwordHash))
        throw new BadRequestException('Cửa hàng đầu tiên cần tài khoản quản trị công ty');
      if (!first && username) throw new ConflictException('Công ty đã có cửa hàng đầu tiên');
      const store = await tx.store.create({ data: { ...data, companyId }, select: { id: true } });
      if (first && username && phone && passwordHash) {
        const loginPhone = normalizePhone(username);
        const conflict = await tx.user.findFirst({
          where: { OR: [{ username: phone }, ...(loginPhone ? [{ phone: loginPhone }] : [])] },
          select: { id: true },
        });
        if (conflict)
          throw new ConflictException('Tên đăng nhập hoặc số điện thoại trùng với tài khoản khác');
        await tx.user.create({
          data: {
            name,
            username: username.toLowerCase(),
            phone,
            passwordHash,
            role: 'admin',
            storeId: store.id,
          },
        });
      }
      return store;
    });
  }
}
