import { Injectable, type RawBodyRequest } from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { AppException } from '../../common/app-exception';
import { AppConfig } from '../../config/app-config';
import { matchesStore, type SepayStore } from '../../config/sepay';
import { PrismaService } from '../../prisma/prisma.service';
import { tenant } from '../../prisma/tenant.interceptor';
import { OrderCommandsService } from '../orders/order-commands.service';
import { getIntent } from './sepay-intent';
import { verifyWebhook, paymentCode, matchesRecipient, type Transaction } from './sepay-webhook';

@Injectable()
export class SepayService {
  constructor(
    private readonly config: AppConfig,
    private readonly db: PrismaService,
    private readonly orders: OrderCommandsService,
  ) {}

  async accept(storeId: string, req: RawBodyRequest<FastifyRequest>) {
    const config = this.config.sepayStores[storeId];
    const event = verifyWebhook(req, config);
    if (event.id === 0 || event.transferType !== 'in' || !matchesRecipient(config, event))
      return { success: true };
    const store = await tenant.exit(() =>
      this.db.store.findUnique({ where: { id: storeId }, select: { companyId: true } }),
    );
    if (!store) throw new AppException(404, 'STORE_NOT_FOUND', 'Không tìm thấy cửa hàng');
    const apply = () => this.record(storeId, config, event);
    if (store.companyId) await tenant.run(store.companyId, apply);
    else await tenant.exit(apply);
    return { success: true };
  }

  private record(storeId: string, config: SepayStore, event: Transaction) {
    const code = paymentCode(event);
    const reference = event.referenceCode || null;
    return this.db.$transaction(async (tx) => {
      if (code) {
        const [owner] = await tx.$queryRaw<
          { store_id: string }[]
        >`SELECT store_id FROM public.sepay_intents WHERE code=${code}`;
        if (owner && owner.store_id !== storeId) return;
      }
      const claimed = await tx.$executeRaw`
        INSERT INTO public.sepay_events(event_id,store_id,code,amount,reference,status)
        VALUES(${event.id},${storeId}::uuid,${code},${event.transferAmount},${reference},'unmatched')
        ON CONFLICT(event_id) DO NOTHING`;
      if (!claimed || !code) return;
      const intent = await getIntent(tx, storeId, { code });
      if (!intent || !matchesStore(config, intent)) return;
      const at = Date.parse(event.transactionDate.replace(' ', 'T') + '+07:00');
      const status =
        !Number.isFinite(at) ||
        at < Math.floor(intent.createdAt.getTime() / 1000) * 1000 ||
        at > Date.now() + 300000
          ? 'invalid_time'
          : intent.amount !== event.transferAmount
            ? 'amount_mismatch'
            : await this.orders.settleQr(tx, storeId, intent, 'SePay ' + event.id);
      const settled = status === 'settled' ? intent.paymentId : null;
      await tx.$executeRaw`UPDATE public.sepay_events SET status=${status},settled_payment=${settled}::uuid WHERE event_id=${event.id}`;
    });
  }
}
