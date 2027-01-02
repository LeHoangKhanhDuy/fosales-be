import { hasQr } from '../../common/plan-access';
import { storeMethods } from '../payments/plan-methods';
import { AppConfig } from '../../config/app-config';
import { matchesStore, freeBins } from '../../config/sepay';
import { PaymentSettingsDto } from './dto/payment-settings.dto';
import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { AuthUser } from '../../common/auth-user';
import { AppException } from '../../common/app-exception';
import { Errors } from '../../common/errors';
import type { ClientInfo } from '../../common/http/client-info';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { definedOnly } from '../catalog/catalog.utils';
import { UpdateStoreDto } from './dto/store.dto';

const STORE_SELECT = {
  id: true,
  code: true,
  name: true,
  address: true,
  phone: true,
  taxCode: true,
  receiptFooter: true,
  branchName: true,
  allowNegativeStock: true,
  cashFloat: true,
  returnDays: true,
} as const;

const notFound = () => new AppException(404, 'STORE_NOT_FOUND', 'Không tìm thấy cửa hàng');

@Injectable()
export class StoresService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: AppConfig,
    private readonly audit: AuditService,
  ) {}

  findById(id: string) {
    return this.prisma.store.findUnique({ where: { id } });
  }

  findByCode(code: string) {
    return this.prisma.store.findUnique({ where: { code } });
  }

  async current(user: AuthUser) {
    const store = await this.prisma.store.findUnique({
      where: { id: user.storeId },
      select: STORE_SELECT,
    });
    if (!store) throw notFound();
    return store;
  }

  async payment(user: AuthUser, storeId = user.storeId) {
    if (storeId !== user.storeId && (user.role !== 'admin' || !user.companyId))
      throw Errors.forbidden();
    const store = await this.prisma.store.findUnique({
      where: { id: storeId, companyId: user.companyId ?? null },
      select: { name: true, paymentSettings: true },
    });
    if (!store) throw notFound();
    return {
      ...store,
      storeId,
      paymentMethods: await storeMethods(this.prisma, storeId),
      sepayReady: matchesStore(this.config.sepayStores[storeId], store.paymentSettings),
    };
  }

  async savePayment(
    user: AuthUser,
    dto: PaymentSettingsDto,
    client: ClientInfo,
    storeId = user.storeId,
  ) {
    if (user.role !== 'admin') throw Errors.forbidden();
    const current = await this.payment(user, storeId);
    if (!hasQr(current.paymentMethods)) throw Errors.forbidden();
    if (
      user.disabledFeatures?.includes('display') &&
      (dto.greeting !== (current.paymentSettings?.greeting ?? '') ||
        dto.background !== (current.paymentSettings?.background ?? ''))
    )
      throw new AppException(
        403,
        'FEATURE_DISABLED',
        'Gói dịch vụ chưa hỗ trợ cấu hình màn hình khách hàng',
      );
    if (!freeBins.has(dto.bin))
      throw new AppException(400, 'BANK_UNSUPPORTED', 'Ngân hàng ngoài gói SePay Free');
    const data = { ...dto, holder: dto.holder.trim() };
    await this.prisma.paymentSettings.upsert({
      where: { storeId },
      create: { ...data, storeId },
      update: data,
    });
    await this.audit.log('STORE_UPDATED', client, {
      userId: user.id,
      meta: { storeId, fields: ['paymentSettings'] },
    });
    return this.payment(user, storeId);
  }

  async updateCurrent(user: AuthUser, dto: UpdateStoreDto, client: ClientInfo) {
    const data = definedOnly(dto);
    if (!Object.keys(data).length) throw Errors.emptyUpdate();
    if (user.role === 'manager' && Object.keys(data).some((field) => field !== 'code')) {
      throw Errors.forbidden();
    }
    const store = await this.prisma.store
      .update({
        where: { id: user.storeId },
        data,
        select: STORE_SELECT,
      })
      .catch((error: unknown) => {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
          throw new AppException(409, 'STORE_CODE_EXISTS', 'Mã cửa hàng đã được sử dụng');
        }
        throw error;
      });
    await this.audit.log('STORE_UPDATED', client, {
      userId: user.id,
      meta: { storeId: store.id, fields: Object.keys(data) },
    });
    return store;
  }
}
