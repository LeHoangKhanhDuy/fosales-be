import { PrismaClient } from '@prisma/client';
import { Errors } from './errors';

export async function companyScope(db: PrismaClient, storeId: string | null, userId: string) {
  const select = {
    id: true,
    active: true,
    startDate: true,
    expires: true,
    cancelled: true,
    servicePlan: {
      select: {
        disabledFeatures: true,
        paymentMethods: true,
        storeLimit: true,
        staffLimit: true,
        productLimit: true,
        monthlyOrderLimit: true,
      },
    },
  } as const;
  const store = storeId
    ? await db.store.findUnique({
        where: { id: storeId },
        select: { status: true, company: { select } },
      })
    : null;
  if (storeId && store?.status !== 'active') throw Errors.forbidden();
  const company = storeId
    ? store?.company
    : await db.company.findUnique({ where: { adminUserId: userId }, select });
  if (!storeId && !company) throw Errors.forbidden();
  if (
    company &&
    ((company.startDate && Date.now() < company.startDate.getTime() - 7 * 3600000) ||
      company.cancelled ||
      !company.active ||
      Date.now() >= company.expires.getTime() + 17 * 3600000)
  )
    throw Errors.forbidden();
  return company ?? null;
}
