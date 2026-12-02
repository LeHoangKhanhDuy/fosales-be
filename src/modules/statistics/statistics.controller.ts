import { Controller, Get, Query } from '@nestjs/common';
import { ApiCookieAuth, ApiOkResponse, ApiSecurity, ApiTags } from '@nestjs/swagger';
import type { AuthUser } from '../../common/auth-user';
import { ACCESS_COOKIE } from '../../common/constants';
import { CurrentUser } from '../../common/decorators/auth.decorators';
import { ManagersOnly } from '../../common/decorators/managers-only.decorator';
import { RevenueQueryDto, RevenueReportQuery } from './revenue-query.dto';
import { StatisticsService } from './statistics.service';

@ApiTags('statistics')
@ApiCookieAuth(ACCESS_COOKIE)
@ApiSecurity('csrf')
@Controller('statistics')
export class StatisticsController {
  constructor(private readonly statistics: StatisticsService) {}

  @Get('revenue/report')
  @ManagersOnly()
  @ApiOkResponse({ description: 'Báo cáo doanh thu theo ngày, kênh bán, giờ và sản phẩm' })
  report(@CurrentUser() user: AuthUser, @Query() query: RevenueReportQuery) {
    return this.statistics.report(user, query);
  }

  @Get('revenue')
  @ManagersOnly()
  @ApiOkResponse({
    description: 'Doanh thu thuần (VND) theo ngày tạo đơn. from bao gồm, to không bao gồm.',
  })
  revenue(@CurrentUser() user: AuthUser, @Query() query: RevenueQueryDto) {
    return this.statistics.revenue(user, query);
  }
}
