import { randomBytes } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { AppException } from '../../common/app-exception';
import { matchesStore, type SepayStore } from '../../config/sepay';

export interface Intent {
  code: string;
  amount: number;
  bin: string;
  account: string;
  orderId: string;
  paymentId: string;
  createdAt: Date;
}

export async function createIntent(
  tx: Prisma.TransactionClient,
  storeId: string,
  config: SepayStore | undefined,
  orderId: string,
  payment: { id: string; amount: number },
) {
  const [settings] = await tx.$queryRaw<{ bin: string; account: string }[]>`
    SELECT bin, account FROM public.payment_settings WHERE store_id = ${storeId}::uuid FOR SHARE`;
  if (!matchesStore(config, settings) || !payment.amount)
    throw new AppException(
      409,
      'SEPAY_NOT_READY',
      'Chưa kết nối SePay với tài khoản nhận tiền của cửa hàng',
    );
  const code = 'FS' + randomBytes(8).toString('hex').toUpperCase();
  await tx.$executeRaw`
    INSERT INTO public.sepay_intents(code, payment_id, order_id, store_id, bin, account, amount)
    VALUES(${code}, ${payment.id}::uuid, ${orderId}::uuid, ${storeId}::uuid, ${settings.bin}, ${settings.account}, ${payment.amount})`;
}

export async function getIntent(
  tx: Prisma.TransactionClient,
  storeId: string,
  key: { code: string } | { orderId: string },
) {
  const [intent] = await tx.$queryRaw<Intent[]>`
    SELECT code, amount, bin, account, order_id AS "orderId", payment_id AS "paymentId", created_at AS "createdAt"
    FROM public.sepay_intents WHERE store_id=${storeId}::uuid
    AND ${'code' in key ? Prisma.sql`code=${key.code}` : Prisma.sql`order_id=${key.orderId}::uuid`}`;
  return intent;
}
