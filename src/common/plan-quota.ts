import { hasQr } from './plan-access';
import { Prisma } from '@prisma/client';
import { AppException } from './app-exception';
import { tenant } from '../prisma/tenant.interceptor';
import type { PrismaService } from '../prisma/prisma.service';
import type { companyScope } from './company-access';

const labels = {
  storeLimit: 'Cửa hàng',
  staffLimit: 'Nhân viên và quản lý',
  productLimit: 'Sản phẩm',
  monthlyOrderLimit: 'Đơn hàng mỗi tháng',
};
type Resource = keyof typeof labels;
type Tx = Prisma.TransactionClient;
type Scope = Awaited<ReturnType<typeof companyScope>>;

function monthRange(now = new Date()) {
  const vn = new Date(now.getTime() + 7 * 3600000);
  const start = (offset: number) =>
    new Date(Date.UTC(vn.getUTCFullYear(), vn.getUTCMonth() + offset, 1, -7));
  return { gte: start(0), lt: start(1) };
}

function usage(tx: Tx, id: string, key: Resource) {
  switch (key) {
    case 'storeLimit':
      return tx.store.count({ where: { companyId: id } });
    case 'staffLimit':
      return tx.user.count({
        where: { store: { companyId: id }, role: { in: ['cashier', 'manager'] } },
      });
    case 'productLimit':
      return tx.product.count({ where: { deletedAt: null } });
    case 'monthlyOrderLimit':
      return tx.order.count({ where: { createdAt: monthRange() } });
  }
}

export async function planAccess(db: PrismaService, scope: Scope) {
  if (!scope) return {};
  const { id, servicePlan } = scope;
  const reached = await Promise.all(
    (Object.keys(labels) as Resource[]).map(async (key) => {
      const limit = servicePlan[key];
      if (limit == null) return;
      const count = () => usage(db, id, key);
      const used = await (key === 'productLimit' || key === 'monthlyOrderLimit'
        ? tenant.run(id, count)
        : count());
      return used >= limit ? key : undefined;
    }),
  );
  return {
    qrEnabled: hasQr(servicePlan.paymentMethods),
    disabledFeatures: servicePlan.disabledFeatures,
    reachedLimits: reached.filter(Boolean),
    limitedResources: (Object.keys(labels) as Resource[]).filter((key) => servicePlan[key] != null),
  };
}

const columns = {
  storeLimit: 'store_limit',
  staffLimit: 'staff_limit',
  productLimit: 'product_limit',
  monthlyOrderLimit: 'monthly_order_limit',
} as const;
export async function checkQuota(tx: Tx, id: string | null | undefined, key: Resource) {
  if (!id) return;
  const [row] = await tx.$queryRaw<
    { cap: number | null }[]
  >`SELECT p.${Prisma.raw(columns[key])} AS cap FROM public.companies c JOIN public.service_plans p ON c.plan=p.name WHERE c.id=${id}::uuid FOR SHARE OF p`;
  if (!row) throw new AppException(403, 'PLAN_REQUIRED', 'Không tìm thấy gói dịch vụ');
  if (row.cap === null) return;
  await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended(${id + key},0))`;
  if ((await usage(tx, id, key)) >= row.cap)
    throw new AppException(
      403,
      'PLAN_LIMIT',
      'Đã đạt giới hạn của gói | ' + labels[key] + ' (' + row.cap + ')',
    );
}
