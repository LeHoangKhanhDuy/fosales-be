import { z } from 'zod';

export const freeBins = new Set([
  '970436',
  '970432',
  '970416',
  '970403',
  '970415',
  '970422',
  '970418',
  '970426',
  '970423',
  '970452',
  '970424',
  '970448',
]);

const accountNumber = z.string().regex(/^\d{4,19}$/);
const store = z
  .object({
    secret: z.string().trim().min(32),
    bin: z.string().refine((value) => freeBins.has(value)),
    account: accountNumber,
    gateway: z.string().trim().min(1),
    primaryAccount: accountNumber.optional(),
  })
  .strict();

export type SepayStore = z.infer<typeof store>;

export function parseSepayStores(raw = '{}') {
  try {
    const config = z.record(z.string().uuid(), store).parse(JSON.parse(raw || '{}'));
    const secrets = Object.values(config).map((s) => s.secret);
    if (new Set(secrets).size !== secrets.length) throw new Error();
    return config;
  } catch {
    throw new Error(
      'SEPAY_STORES không hợp lệ. Kiểm tra UUID, BIN, số tài khoản và khóa riêng từng cửa hàng.',
    );
  }
}

export function matchesStore(
  config: SepayStore | undefined,
  settings?: { account: string; bin: string } | null,
) {
  return !!config && config.bin === settings?.bin && config.account === settings.account;
}
