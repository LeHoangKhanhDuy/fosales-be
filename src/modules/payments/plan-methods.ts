import type { Prisma } from '@prisma/client';
import { AppException } from '../../common/app-exception';

export const checkoutMethods = ['cash', 'transfer', 'card', 'ewallet'] as const;

export async function storeMethods(tx: Prisma.TransactionClient, storeId: string) {
  const [store] = await tx.$queryRaw<{ companyId: string | null; methods: string[] | null }[]>`
 SELECT s.company_id AS "companyId", p.payment_methods AS methods
 FROM public.stores s
 LEFT JOIN public.companies c ON c.id=s.company_id
 LEFT JOIN public.service_plans p ON p.name=c.plan
 WHERE s.id=${storeId}::uuid`;
  if (!store) return [];
  return store.companyId ? (store.methods ?? []) : [...checkoutMethods];
}

export async function checkMethods(
  tx: Prisma.TransactionClient,
  storeId: string,
  methods: string[],
) {
  if (!methods.length) return;
  const allowed = await storeMethods(tx, storeId);
  if (methods.some((method) => !allowed.includes(method)))
    throw new AppException(
      403,
      'PLAN_PAYMENT_DISABLED',
      'Gói dịch vụ không hỗ trợ phương thức thanh toán này. Vui lòng chọn lại.',
    );
}
