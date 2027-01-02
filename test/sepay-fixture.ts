import { createHmac, randomUUID } from 'node:crypto';
import { AppConfig } from '../src/config/app-config';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import type { TestData } from './support';
export const recipient = { bin: '970436', account: '001234567', holder: 'QA' };
const secret = randomUUID();
let eventId = Date.now();
export function sepayFixture(app: NestFastifyApplication, data: TestData) {
  async function webhook(
    code: string,
    amount: number,
    extra: Record<string, unknown> = {},
    token: string = secret,
    offset = 0,
  ) {
    const timestamp = String(Math.floor(Date.now() / 1000) + offset);
    const payload = JSON.stringify({
      id: ++eventId,
      gateway: 'Vietcombank',
      accountNumber: recipient.account,
      transferType: 'in',
      transferAmount: amount,
      content: 'CK ' + code,
      code,
      transactionDate: new Date(Date.now() + 7 * 3600000)
        .toISOString()
        .slice(0, 19)
        .replace('T', ' '),
      ...extra,
    });
    const signature =
      'sha256=' +
      createHmac('sha256', token)
        .update(timestamp + '.' + payload)
        .digest('hex');
    const response = await app.inject({
      method: 'POST',
      url: '/api/payments/sepay/' + (await data.store()),
      payload,
      headers: {
        'content-type': 'application/json',
        'x-sepay-signature': signature,
        'x-sepay-timestamp': timestamp,
      },
    });
    return response.statusCode;
  }
  async function enable() {
    app.get(AppConfig).sepayStores[await data.store()] = {
      ...recipient,
      gateway: 'Vietcombank',
      secret,
    };
    await data.prisma.paymentSettings.create({
      data: { storeId: await data.store(), ...recipient, greeting: '', background: '' },
    });
  }
  async function clear() {
    if (data) {
      const store = await data.store();
      await data.prisma.$executeRaw`DELETE FROM public.sepay_events WHERE store_id=${store}::uuid`;
      await data.prisma.$executeRaw`DELETE FROM public.sepay_intents WHERE store_id=${store}::uuid`;
    }
  }
  return { webhook, enable, clear };
}
