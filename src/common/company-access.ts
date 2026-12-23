import { PrismaClient } from '@prisma/client';
import { Errors } from './errors';

export async function companyScope(db: PrismaClient, storeId: string | null) {
  if (!storeId) throw Errors.forbidden();
  const store = await db.store.findUnique({
    where: { id: storeId },
    select: {
      status: true,
      companyId: true,
      company: { select: { active: true, startDate: true, expires: true, cancelled: true } },
    },
  });
  if (!store || store.status !== 'active') throw Errors.forbidden();
  const company = store.company;
  if (
    company &&
    ((company.startDate && Date.now() < company.startDate.getTime() - 7 * 3600000) ||
      company.cancelled ||
      !company.active ||
      Date.now() >= company.expires.getTime() + 17 * 3600000)
  )
    throw Errors.forbidden();
  return store.companyId;
}
