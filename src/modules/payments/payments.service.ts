import { getIntent } from './sepay-intent';
import { Injectable } from '@nestjs/common';
import { AppException } from '../../common/app-exception';
import type { AuthUser } from '../../common/auth-user';
import { PrismaService } from '../../prisma/prisma.service';
import { tenant } from '../../prisma/tenant.interceptor';
import { StoresService } from '../stores/stores.service';
import { vietQr } from './viet-qr';

@Injectable()
export class PaymentsService {
  constructor(
    private readonly db: PrismaService,
    private readonly stores: StoresService,
  ) {}

  async status(user: AuthUser, id: string) {
    const [row] = await this.db.$queryRaw<{ paymentId: string; status: string; review: boolean }[]>`
      SELECT p.id AS "paymentId", p.status::text AS status,
      EXISTS (SELECT 1 FROM public.sepay_events e WHERE e.store_id=i.store_id AND e.code=i.code AND e.status <> 'settled') AS review
      FROM public.sepay_intents i
      JOIN order_payments p ON p.id=i.payment_id AND p.order_id=i.order_id
      JOIN orders o ON o.id=i.order_id AND o.store_id=i.store_id
      WHERE i.order_id=${id}::uuid AND i.store_id=${user.storeId}::uuid`;
    if (!row) throw new AppException(404, 'QR_NOT_FOUND', 'Không có giao dịch SePay tại cửa hàng');
    return row;
  }

  async qr(user: AuthUser, id: string) {
    const order = await this.db.order.findFirst({
      where: { id, storeId: user.storeId },
      select: {
        status: true,
        payments: {
          where: { status: 'pending' },
          select: { id: true, amount: true, method: true },
        },
      },
    });
    if (!order) throw new AppException(404, 'ORDER_NOT_FOUND', 'Không tìm thấy đơn tại cửa hàng');
    const [payment] = order.payments;
    if (
      order.status !== 'pending' ||
      order.payments.length !== 1 ||
      !['transfer', 'ewallet'].includes(payment.method)
    )
      throw new AppException(409, 'QR_NOT_PENDING', 'Đơn không có khoản chờ thanh toán QR hợp lệ');
    const { paymentSettings, sepayReady } = await tenant.exit(() => this.stores.payment(user));
    if (!paymentSettings || !sepayReady)
      throw new AppException(409, 'QR_NOT_CONFIGURED', 'Chưa kết nối SePay tại cửa hàng');
    const { bin, account, holder } = paymentSettings;
    const recipient = { bin, account, holder };
    const intent = await getIntent(this.db, user.storeId, { orderId: id });
    if (
      !intent ||
      intent.paymentId !== payment.id ||
      intent.amount !== payment.amount ||
      intent.bin !== bin ||
      intent.account !== account
    )
      throw new AppException(
        409,
        'QR_UNAVAILABLE',
        'Đơn không có mã SePay phù hợp với cấu hình hiện tại',
      );
    const payload = vietQr(recipient, payment.amount, intent.code);
    if (!payload) throw new AppException(409, 'QR_INVALID_DATA', 'Thông tin tạo QR không hợp lệ');
    return {
      paymentCode: intent.code,
      paymentId: payment.id,
      amount: payment.amount,
      recipient,
      payload,
    };
  }
}
