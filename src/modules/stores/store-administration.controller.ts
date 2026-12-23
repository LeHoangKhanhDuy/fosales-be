import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { AuthUser } from '../../common/auth-user';
import { CurrentUser, Roles } from '../../common/decorators/auth.decorators';
import {
  CreateStoreDto,
  StaffCreateDto,
  StaffUpdateDto,
  StoreIdentityDto,
} from './dto/store-administration.dto';
import { StoreAdministrationService } from './store-administration.service';

@ApiTags('stores')
@Controller('stores')
@Roles('admin', 'manager')
export class StoreAdministrationController {
  constructor(private readonly administration: StoreAdministrationService) {}

  @Get()
  list(@CurrentUser() actor: AuthUser) {
    return this.administration.list(actor);
  }

  @Post()
  @Roles('admin')
  create(@CurrentUser() actor: AuthUser, @Body() dto: CreateStoreDto) {
    return this.administration.createStore(actor, dto);
  }

  @Patch(':storeId')
  @Roles('admin')
  edit(
    @CurrentUser() actor: AuthUser,
    @Param('storeId', ParseUUIDPipe) storeId: string,
    @Body() dto: StoreIdentityDto,
  ) {
    return this.administration.editStore(actor, dto, storeId);
  }

  @Post(':storeId/staff')
  @Roles('admin')
  createStaff(
    @CurrentUser() actor: AuthUser,
    @Param('storeId', ParseUUIDPipe) storeId: string,
    @Body() dto: StaffCreateDto,
  ) {
    return this.administration.createStaff(actor, storeId, dto);
  }

  @Get('staff')
  @Roles('admin')
  companyStaff(@CurrentUser() actor: AuthUser) {
    return this.administration.staff(actor);
  }

  @Get(':storeId/staff')
  staff(@CurrentUser() actor: AuthUser, @Param('storeId', ParseUUIDPipe) storeId: string) {
    return this.administration.staff(actor, storeId);
  }

  @Patch(':storeId/staff/:id')
  updateStaff(
    @CurrentUser() actor: AuthUser,
    @Param('storeId', ParseUUIDPipe) storeId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: StaffUpdateDto,
  ) {
    return this.administration.updateStaff(actor, storeId, id, dto);
  }
}
