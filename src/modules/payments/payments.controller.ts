import { Controller, Get, Header, Param, ParseUUIDPipe } from '@nestjs/common';
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import type { AuthUser } from '../../common/auth-user';
import { ACCESS_COOKIE } from '../../common/constants';
import { ApiErrors } from '../../common/decorators/api-errors.decorator';
import { CurrentUser } from '../../common/decorators/auth.decorators';
import { BanksService } from './banks.service';
import { PaymentsService } from './payments.service';

@ApiTags('payments')
@ApiCookieAuth(ACCESS_COOKIE)
@Controller('payments')
export class PaymentsController {
  constructor(
    private readonly banks: BanksService,
    private readonly payments: PaymentsService,
  ) {}

  @Get('banks')
  @ApiErrors(401, 503)
  list() {
    return this.banks.list();
  }

  @Get('orders/:id/qr')
  @Header('Cache-Control', 'private, no-store')
  @ApiErrors(400, 401, 404, 409)
  qr(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.payments.qr(user, id);
  }
}
