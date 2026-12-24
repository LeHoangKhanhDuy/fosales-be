import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { ApiTags, ApiCookieAuth, ApiSecurity } from '@nestjs/swagger';
import { ManagersOnly } from '../../common/decorators/managers-only.decorator';
import { CurrentUser } from '../../common/decorators/auth.decorators';
import type { AuthUser } from '../../common/auth-user';
import { ACCESS_COOKIE } from '../../common/constants';
import { LinkProductsDto, UpdateSupplyDto } from './dto/supplier-product.dto';
import { SupplierProductsService } from './supplier-products.service';

@ApiTags('suppliers')
@ApiCookieAuth(ACCESS_COOKIE)
@ApiSecurity('csrf')
@ManagersOnly()
@Controller()
export class SupplierProductsController {
  constructor(private readonly catalog: SupplierProductsService) {}
  @Get('suppliers/:id/products')
  list(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.catalog.list(id, user.storeId);
  }
  @Get('products/:productId/suppliers')
  suppliers(@Param('productId', ParseUUIDPipe) productId: string) {
    return this.catalog.suppliers(productId);
  }
  @Post('suppliers/:id/products')
  link(@Param('id', ParseUUIDPipe) id: string, @Body() dto: LinkProductsDto) {
    return this.catalog.link(id, dto.items);
  }
  @Patch('suppliers/:id/products/:productId')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('productId', ParseUUIDPipe) productId: string,
    @Body() dto: UpdateSupplyDto,
  ) {
    return this.catalog.change(id, productId, dto);
  }
  @Delete('suppliers/:id/products/:productId')
  remove(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('productId', ParseUUIDPipe) productId: string,
  ) {
    return this.catalog.change(id, productId);
  }
}
