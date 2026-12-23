import { CompanyLogoInterceptor, type CompanyRequest } from './company-logo.interceptor';
import {
  Body,
  Req,
  Header,
  UseInterceptors,
  StreamableFile,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
} from '@nestjs/common';
import { ApiTags, ApiConsumes } from '@nestjs/swagger';
import { Roles } from '../../common/decorators/auth.decorators';
import { PlansService } from './plans.service';
import {
  BranchDto,
  CompanyDto,
  NewBranchDto,
  PlanDto,
  SubscriptionDto,
  CompanyUpdateDto,
} from './platform.dto';
import { PlatformService } from './platform.service';

@ApiTags('platform')
@Controller('platform')
@Roles('super_admin')
export class PlatformController {
  constructor(
    private readonly service: PlatformService,
    private readonly plans: PlansService,
  ) {}

  @Get('plans')
  listPlans() {
    return this.plans.list();
  }

  @Post('plans')
  createPlan(@Body() input: PlanDto) {
    return this.plans.save(input);
  }

  @Patch('plans/:id')
  editPlan(@Param('id', ParseUUIDPipe) id: string, @Body() input: PlanDto) {
    return this.plans.save(input, id);
  }

  @Post('companies/:id/renew')
  renew(@Param('id', ParseUUIDPipe) id: string, @Body() input: SubscriptionDto) {
    return this.plans.renew(id, input);
  }

  @Post('companies/:id/cancel')
  cancel(@Param('id', ParseUUIDPipe) id: string) {
    return this.plans.cancel(id);
  }

  @Get()
  list() {
    return this.service.list();
  }

  @Get('companies/:id/logo')
  @Header('Cache-Control', 'private, no-store')
  async logo(@Param('id', ParseUUIDPipe) id: string) {
    return new StreamableFile(await this.service.logo(id), { type: 'image/webp' });
  }

  @Post('companies')
  @ApiConsumes('application/json', 'multipart/form-data')
  @UseInterceptors(CompanyLogoInterceptor)
  createCompany(@Body() input: CompanyDto, @Req() req: CompanyRequest) {
    return this.service.company(input, undefined, req.companyLogo);
  }

  @Patch('companies/:id')
  @ApiConsumes('application/json', 'multipart/form-data')
  @UseInterceptors(CompanyLogoInterceptor)
  updateCompany(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() input: CompanyUpdateDto,
    @Req() req: CompanyRequest,
  ) {
    return this.service.company(input, id, req.companyLogo);
  }

  @Post('stores')
  createStore(@Body() input: NewBranchDto) {
    return this.service.branch(input);
  }

  @Patch('stores/:id')
  updateStore(@Param('id', ParseUUIDPipe) id: string, @Body() input: BranchDto) {
    return this.service.branch(input, id);
  }
}
