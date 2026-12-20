import type { Prisma } from '@prisma/client';
import { AppException } from '../../common/app-exception';

type Tx = Prisma.TransactionClient;

export async function recordShiftActivity(tx: Tx, storeId: string, cashierId: string) {
  const [shift] = await tx.$queryRaw<{ id: string }[]>`
    UPDATE work_shifts SET version = version + 1
    WHERE store_id = ${storeId}::uuid AND cashier_id = ${cashierId}::uuid AND closed_at IS NULL
    RETURNING id`;
  return shift?.id;
}

export async function touchOrderShift(tx: Tx, id: string | null) {
  if (!id) return;
  const result = await tx.workShift.updateMany({
    where: { id, closedAt: null },
    data: { version: { increment: 1 } },
  });
  if (!result.count)
    throw new AppException(409, 'SHIFT_CLOSED', 'Ca đã kết thúc. Hãy lập phiếu trả hàng.');
}

export async function report(tx: Tx, id: string) {
  const shift = await tx.workShift.findUniqueOrThrow({
    where: { id },
    include: {
      cashier: { select: { name: true } },
      store: { select: { name: true } },
      entries: { orderBy: { createdAt: 'asc' } },
    },
  });
  const orders = await tx.order.groupBy({
    by: ['status'],
    where: { shiftId: id, status: { not: 'cancelled' } },
    _count: true,
    _sum: { total: true },
  });
  const payments = await tx.orderPayment.groupBy({
    by: ['method'],
    where: { order: { shiftId: id }, status: 'confirmed' },
    _sum: { amount: true },
  });
  const refunds = await tx.returnReceipt.groupBy({
    by: ['refundMethod'],
    where: { shiftId: id },
    _sum: { refundTotal: true, cashRefund: true },
  });
  const methods = { cash: 0, transfer: 0, card: 0, ewallet: 0, points: 0 };
  for (const p of payments) methods[p.method] = p._sum.amount ?? 0;
  let refunded = 0;
  let cashRefund = 0;
  for (const r of refunds) {
    const amount = r._sum.cashRefund ?? 0;
    refunded += r._sum.refundTotal ?? 0;
    if (r.refundMethod === 'cash') cashRefund += amount;
    else methods[r.refundMethod] -= amount;
    methods.points -= (r._sum.refundTotal ?? 0) - amount;
  }
  const sales = orders.filter((o) => o.status !== 'pending');
  const income = shift.entries.reduce((sum, e) => sum + Math.max(e.amount, 0), 0);
  const expense = shift.entries.reduce((sum, e) => sum + Math.max(-e.amount, 0), 0);
  const expected = shift.opening + methods.cash - cashRefund + income - expense;
  return {
    ...shift,
    methods,
    refunded,
    cashRefund,
    income,
    expense,
    expected,
    pending: orders.find((o) => o.status === 'pending')?._count ?? 0,
    completed: sales.reduce((sum, o) => sum + o._count, 0),
    revenue: sales.reduce((sum, o) => sum + (o._sum.total ?? 0), 0) - refunded,
    difference: shift.counted === null ? null : shift.counted - expected,
    handover: shift.counted === null ? null : shift.counted - shift.retained,
  };
}
