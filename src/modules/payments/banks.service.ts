import { freeBins } from '../../config/sepay';
import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { AppException } from '../../common/app-exception';
import { AppConfig } from '../../config/app-config';

const bankResponse = z.object({
  code: z.literal('00'),
  data: z
    .array(
      z.object({
        bin: z.string().regex(/^\d{6}$/),
        shortName: z.string().trim().min(1),
        name: z.string(),
        code: z.string(),
        logo: z.string().nullish(),
        roundLogo: z.string().nullish(),
      }),
    )
    .min(1),
});

export interface Bank {
  bin: string;
  label: string;
  logo: string;
  keywords: string;
}

@Injectable()
export class BanksService {
  private cached?: Bank[];
  private refreshAt = 0;
  private pending?: Promise<Bank[]>;

  constructor(private readonly config: AppConfig) {}

  async list() {
    if (this.cached && Date.now() < this.refreshAt) return this.cached;
    this.pending ??= this.refresh().finally(() => {
      this.pending = undefined;
    });
    return this.pending;
  }

  private async refresh() {
    const { url, timeout, ttl } = this.config.vietQr;
    try {
      const response = await fetch(url, {
        signal: AbortSignal.timeout(timeout),
        redirect: 'error',
      });
      if (!response.ok) throw new Error('VietQR unavailable');
      const { data } = bankResponse.parse(await response.json());
      const banks = new Map<string, Bank>();
      for (const bank of data) {
        if (!freeBins.has(bank.bin)) continue;
        const keywords = [bank.shortName, bank.code, bank.name, bank.bin].join(' ');
        const existing = banks.get(bank.bin);
        if (existing) {
          existing.label += ' / ' + bank.shortName;
          existing.keywords += ' ' + keywords;
        } else {
          const logo =
            [bank.roundLogo, bank.logo].find((src) => src?.startsWith('https://cdn.vietqr.io/')) ??
            '';
          banks.set(bank.bin, { bin: bank.bin, label: bank.shortName, logo, keywords });
        }
      }
      if (!banks.size) throw new Error('No supported banks');
      this.cached = [...banks.values()].sort((a, b) => a.label.localeCompare(b.label, 'vi'));
      this.refreshAt = Date.now() + ttl * 1000;
      return this.cached;
    } catch {
      if (!this.cached)
        throw new AppException(
          503,
          'BANKS_UNAVAILABLE',
          'Không tải được danh sách ngân hàng VietQR',
        );
      this.refreshAt = Date.now() + Math.min(ttl, 60) * 1000;
      return this.cached;
    }
  }
}
