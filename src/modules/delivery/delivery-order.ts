import type { Prisma } from '@prisma/client';
import { AppException } from '../../common/app-exception';

export interface DeliveryOrder {
  fee: number;
  method: 'cash' | 'transfer';
  attach: (tx: Prisma.TransactionClient, orderId: string) => Promise<void>;
}
export const changed = () =>
  new AppException(409, 'DELIVERY_CHANGED', 'Đơn đã thay đổi. Hãy tải lại danh sách giao hàng.');
export function deliveryPayment(amount: number, method: DeliveryOrder['method']) {
  if (amount > 2000000000) throw new AppException(400, 'AMOUNT_LIMIT', 'Tổng tiền vượt giới hạn');
  return {
    pending: true,
    paidTotal: 0,
    changeAmount: 0,
    payments: [{ amount, method, tendered: null, reference: null, status: 'pending' as const }],
  };
}
export async function finishDelivery(
  tx: Prisma.TransactionClient,
  orderId: string,
  storeId: string,
  status: 'completed' | 'cancelled',
) {
  const result = await tx.delivery.updateMany({
    where: {
      orderId,
      storeId,
      status: status === 'completed' ? 'delivering' : { in: ['assigned', 'delivering'] },
    },
    data: { status, version: { increment: 1 } },
  });
  if (!result.count) throw changed();
}
