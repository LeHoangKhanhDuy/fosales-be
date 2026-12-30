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

  async qr(user: AuthUser, id: string) {
    const order = await this.db.order.findFirst({
      where: { id, storeId: user.storeId, channel: 'pos' },
      select: {
        code: true,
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
    const { paymentSettings } = await tenant.exit(() => this.stores.payment(user));
    if (!paymentSettings)
      throw new AppException(409, 'QR_NOT_CONFIGURED', 'Chưa cấu hình tài khoản nhận tiền');
    const { bin, account, holder } = paymentSettings;
    const recipient = { bin, account, holder };
    const payload = vietQr(recipient, payment.amount, order.code);
    if (!payload) throw new AppException(409, 'QR_INVALID_DATA', 'Thông tin tạo QR không hợp lệ');
    return { paymentId: payment.id, amount: payment.amount, recipient, payload };
  }
}
