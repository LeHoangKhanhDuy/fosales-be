import { Body, Controller, HttpCode, Post } from '@nestjs/common';
import { ApiCookieAuth, ApiSecurity, ApiTags } from '@nestjs/swagger';
import type { AuthUser } from '../../common/auth-user';
import { ACCESS_COOKIE } from '../../common/constants';
import { CurrentUser } from '../../common/decorators/auth.decorators';
import { PrismaService } from '../../prisma/prisma.service';
import { promotionInclude } from '../promotions/promotion.mapper';
import { rankVouchers } from './voucher-options';
import { QuoteDto } from './dto/order.dto';
import { PricingService } from './pricing.service';

@ApiTags('promotions')
@ApiCookieAuth(ACCESS_COOKIE)
@ApiSecurity('csrf')
@Controller('promotions/vouchers')
export class VoucherOptionsController {
  constructor(
    private readonly db: PrismaService,
    private readonly pricing: PricingService,
  ) {}

  @Post('available')
  @HttpCode(200)
  async available(@CurrentUser() user: AuthUser, @Body() { items, customerId }: QuoteDto) {
    const now = new Date();
    const [cart, rows] = await Promise.all([
      this.pricing.price(
        this.db,
        { disabledFeatures: user.disabledFeatures, storeId: user.storeId, items, customerId },
        { strict: false },
      ),
      this.db.promotion.findMany({
        where: {
          kind: 'voucher',
          voucherMode: { in: ['public', 'auto'] },
          state: 'active',
          startAt: { lte: now },
          OR: [{ endAt: null }, { endAt: { gt: now } }],
        },
        include: promotionInclude,
        orderBy: { code: 'asc' },
      }),
    ]);
    const limited = rows.filter((row) => row.perCustomerLimit).map((row) => row.id);
    const counts =
      customerId && limited.length
        ? await this.db.promotionRedemption.groupBy({
            by: ['promotionId'],
            where: { customerId, revokedAt: null, promotionId: { in: limited } },
            _count: true,
          })
        : [];
    return rankVouchers(cart, rows, new Map(counts.map((row) => [row.promotionId, row._count])));
  }
}
