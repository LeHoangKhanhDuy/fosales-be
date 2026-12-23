import { APP_INTERCEPTOR } from '@nestjs/core';
import { CatalogEvents } from './catalog-events';
import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { ProductCommandsService } from './product-commands.service';
import { ProductsController } from './products.controller';
import { ProductsService } from './products.service';
import { StockModule } from '../stock/stock.module';

@Module({
  imports: [AuditModule, StockModule],
  controllers: [ProductsController],
  providers: [
    CatalogEvents,
    { provide: APP_INTERCEPTOR, useExisting: CatalogEvents },
    ProductsService,
    ProductCommandsService,
  ],
  exports: [ProductsService],
})
export class ProductsModule {}
