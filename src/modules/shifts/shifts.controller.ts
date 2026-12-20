import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { ApiCookieAuth, ApiSecurity, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../common/decorators/auth.decorators';
import { ManagersOnly } from '../../common/decorators/managers-only.decorator';
import { ACCESS_COOKIE } from '../../common/constants';
import type { AuthUser } from '../../common/auth-user';
import { OpenShift, CashEntry, CashBreakdown, CountCash, ShiftFilter, Version } from './shift.dto';
import { ShiftsService } from './shifts.service';

const shiftId = () => Param('id', ParseUUIDPipe);
@ApiTags('shifts')
@ApiCookieAuth(ACCESS_COOKIE)
@ApiSecurity('csrf')
@Controller('shifts')
export class ShiftsController {
  constructor(private readonly shifts: ShiftsService) {}
  @Get('current') current(@CurrentUser() user: AuthUser) {
    return this.shifts.get(user);
  }
  @Get() list(@CurrentUser() user: AuthUser, @Query() query: ShiftFilter) {
    return this.shifts.list(user, query);
  }
  @Get(':id') detail(@CurrentUser() user: AuthUser, @shiftId() id: string) {
    return this.shifts.get(user, id);
  }
  @Post() open(@CurrentUser() user: AuthUser, @Body() body: OpenShift) {
    return this.shifts.open(user, body);
  }
  @Post(':id/entries') entry(
    @CurrentUser() user: AuthUser,
    @shiftId() id: string,
    @Body() body: CashEntry,
  ) {
    return this.shifts.change(user, id, { body, action: 'entry' });
  }
  @Post(':id/reserve')
  reserve(@CurrentUser() user: AuthUser, @shiftId() id: string, @Body() body: CashBreakdown) {
    return this.shifts.change(user, id, { body, action: 'reserve' });
  }
  @Put(':id/draft') draft(
    @CurrentUser() user: AuthUser,
    @shiftId() id: string,
    @Body() body: CountCash,
  ) {
    return this.shifts.change(user, id, { body, action: 'draft' });
  }
  @Post(':id/close') close(
    @CurrentUser() user: AuthUser,
    @shiftId() id: string,
    @Body() body: CountCash,
  ) {
    return this.shifts.change(user, id, { body, action: 'close' });
  }
  @ManagersOnly() @Post(':id/approve') approve(
    @CurrentUser() user: AuthUser,
    @shiftId() id: string,
    @Body() body: Version,
  ) {
    return this.shifts.change(user, id, { body, action: 'approve' });
  }
}
