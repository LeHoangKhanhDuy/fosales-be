import { createHmac } from 'node:crypto';
import { z } from 'zod';
import type { RawBodyRequest } from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { AppException } from '../../common/app-exception';
import { safeEqual } from '../../common/security/crypto';
import type { SepayStore } from '../../config/sepay';

const payload = z.object({
  id: z.number().int().nonnegative().safe(),
  transferType: z.enum(['in', 'out']),
  transferAmount: z.number().int().nonnegative().safe(),
  accountNumber: z.string(),
  subAccount: z.string().nullish(),
  gateway: z.string(),
  referenceCode: z.string().max(256).nullish(),
  transactionDate: z.string(),
  code: z.string().nullish(),
  content: z.string(),
});

export type Transaction = z.infer<typeof payload>;

export function verifyWebhook(req: RawBodyRequest<FastifyRequest>, config?: SepayStore) {
  const timestamp = req.headers['x-sepay-timestamp'];
  const signature = req.headers['x-sepay-signature'];
  const invalid = () => new AppException(401, 'SEPAY_SIGNATURE', 'Chữ ký SePay không hợp lệ');
  if (
    !config ||
    !req.rawBody ||
    typeof signature !== 'string' ||
    typeof timestamp !== 'string' ||
    !/^\d{10}$/.test(timestamp) ||
    Math.abs(Math.floor(Date.now() / 1000) - Number(timestamp)) > 300
  )
    throw invalid();
  const mac = createHmac('sha256', config.secret)
    .update(timestamp + '.')
    .update(req.rawBody)
    .digest('hex');
  if (!safeEqual('sha256=' + mac, signature)) throw invalid();
  const parsed = payload.safeParse(req.body);
  if (!parsed.success) throw new AppException(400, 'SEPAY_INVALID', 'Giao dịch SePay không hợp lệ');
  return parsed.data;
}

export function paymentCode(event: Transaction) {
  const codes = new Set(
    event.content.toUpperCase().match(/(?<![A-Z0-9])FS[0-9A-F]{16}(?![A-Z0-9])/g),
  );
  const [code] = codes;
  return codes.size === 1 && (!event.code || event.code.toUpperCase() === code) ? code : null;
}

export function matchesRecipient(config: SepayStore, event: Transaction) {
  return (
    event.gateway.trim().toUpperCase() === config.gateway.toUpperCase() &&
    event.accountNumber === (config.primaryAccount ?? config.account) &&
    (config.primaryAccount
      ? event.subAccount === config.account
      : !event.subAccount || event.subAccount === config.account)
  );
}
