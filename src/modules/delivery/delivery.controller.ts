import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiTags, ApiCookieAuth, ApiSecurity } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { AuthUser } from '../../common/auth-user';
import { ACCESS_COOKIE } from '../../common/constants';
import { Client, CurrentUser, Roles } from '../../common/decorators/auth.decorators';
import { ManagersOnly } from '../../common/decorators/managers-only.decorator';
import type { ClientInfo } from '../../common/http/client-info';
import { PrismaService } from '../../prisma/prisma.service';
import { DeliveryService } from './delivery.service';
import {
  AddressDto,
  DispatchDto,
  DraftDto,
  DriverDto,
  ListDto,
  RateDto,
  TransitionDto,
} from './delivery.dto';

@ApiTags('deliveries')
@ApiCookieAuth(ACCESS_COOKIE)
@ApiSecurity('csrf')
@Roles('admin', 'manager', 'cashier')
@Controller('deliveries')
export class DeliveryController {
  constructor(
    private service: DeliveryService,
    private db: PrismaService,
  ) {}
  @Get('settings') setup(@CurrentUser() u: AuthUser) {
    return this.service.setup(u.storeId);
  }
  @Put('settings')
  @ManagersOnly()
  rate(@CurrentUser() { storeId }: AuthUser, @Body() dto: RateDto) {
    return this.db.deliveryRate.upsert({
      where: { storeId },
      create: { storeId, ...dto },
      update: dto,
    });
  }
  @Post('quote')
  @Throttle({ default: { limit: 30, ttl: 60000 } })
  quote(@CurrentUser() u: AuthUser, @Body() dto: AddressDto) {
    return this.service.quote(u.storeId, dto.address);
  }
  @Get('drivers') drivers(@CurrentUser() u: AuthUser) {
    return this.db.driver.findMany({
      where: { storeId: u.storeId, ...(u.role === 'cashier' ? { active: true } : {}) },
      orderBy: { name: 'asc' },
      include: {
        _count: {
          select: { deliveries: { where: { status: { in: ['assigned', 'delivering'] } } } },
        },
      },
    });
  }
  @Post('drivers')
  @ManagersOnly()
  add(@CurrentUser() u: AuthUser, @Body() dto: DriverDto) {
    return this.service.driver(u.storeId, dto);
  }
  @Patch('drivers/:id')
  @ManagersOnly()
  edit(@CurrentUser() u: AuthUser, @Body() dto: DriverDto, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.driver(u.storeId, dto, id);
  }
  @Get() list(@CurrentUser() u: AuthUser, @Query() q: ListDto) {
    return this.service.list(u.storeId, q);
  }
  @Put('draft') draft(@CurrentUser() u: AuthUser, @Body() dto: DraftDto) {
    return this.service.draft(u.storeId, dto);
  }
  @Post() dispatch(
    @CurrentUser() u: AuthUser,
    @Body() dto: DispatchDto,
    @Client() client: ClientInfo,
  ) {
    return this.service.dispatch(u, dto, client);
  }
  @Patch(':id') transition(
    @CurrentUser() u: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: TransitionDto,
    @Client() client: ClientInfo,
  ) {
    return this.service.transition(u, id, dto, client);
  }
}
