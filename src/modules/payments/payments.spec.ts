import { AppConfig } from '../../config/app-config';
import { BanksService } from './banks.service';
import { vietQr } from './viet-qr';

afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
});

it('keeps the original VietQR payload and checksum', () => {
  const recipient = { bin: '970436', account: '123456789' };
  expect(vietQr(recipient, 125000, 'HD261225-0002')).toBe(
    '00020101021238530010A0000007270123000697043601091234567890208QRIBFTTA530370454061250005802VN62170813HD261225-00026304333E',
  );
  expect(vietQr(recipient, 0, 'HD261225-0002')).toBe('');
});

it('shares concurrent requests, refreshes after 24h and retries after an outage', async () => {
  jest.useFakeTimers();
  const service = new BanksService({
    vietQr: { url: 'https://api.vietqr.io/v2/banks', ttl: 86400, timeout: 10000 },
  } as AppConfig);
  const fetcher = jest.spyOn(global, 'fetch').mockRejectedValue(new Error('offline'));
  await expect(service.list()).rejects.toMatchObject({ body: { statusCode: 503 } });
  const data = [
    { bin: '999999', shortName: 'OTHER', name: 'Other', code: 'OTH' },
    { bin: '970436', shortName: 'VCB', name: 'Vietcombank', code: 'VCB' },
  ];
  fetcher.mockResolvedValueOnce(Response.json({ code: '00', data }));
  const [a, b] = await Promise.all([service.list(), service.list()]);
  expect(a).toBe(b);
  expect(a.map((bank) => bank.bin)).toEqual(['970436']);
  jest.advanceTimersByTime(86399999);
  expect(await service.list()).toBe(a);
  expect(fetcher).toHaveBeenCalledTimes(2);
  jest.advanceTimersByTime(1);
  expect(await service.list()).toBe(a);
  expect(fetcher).toHaveBeenCalledTimes(3);
  jest.advanceTimersByTime(60000);
  fetcher.mockResolvedValueOnce(Response.json({ code: '00', data }));
  expect(await service.list()).not.toBe(a);
  expect(fetcher).toHaveBeenCalledTimes(4);
});
