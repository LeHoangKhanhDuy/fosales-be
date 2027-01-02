import { PlatformModule } from './modules/platform/platform.module';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { TenantInterceptor } from './prisma/tenant.interceptor';
import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerModule } from '@nestjs/throttler';
import { LoggerModule } from 'nestjs-pino';
import { CsrfGuard } from './common/guards/csrf.guard';
import { IpThrottlerGuard } from './common/guards/ip-throttler.guard';
import { JwtAuthGuard } from './common/guards/jwt-auth.guard';
import { RolesGuard } from './common/guards/roles.guard';
import { loadConfig } from './config/app-config';
import { AppConfigModule } from './config/config.module';
import { loggerParams } from './config/logger.config';
import { AuditModule } from './modules/audit/audit.module';
import { AuthModule } from './modules/auth/auth.module';
import { CatalogModule } from './modules/catalog/catalog.module';
import { InventoryModule } from './modules/inventory/inventory.module';
import { ProductsModule } from './modules/products/products.module';
import { UploadsModule } from './modules/uploads/uploads.module';
import { HealthModule } from './modules/health/health.module';
import { ProfileModule } from './modules/profile/profile.module';
import { ShiftsModule } from './modules/shifts/shifts.module';
import { StatisticsModule } from './modules/statistics/statistics.module';
import { StoresModule } from './modules/stores/stores.module';
import { CustomersModule } from './modules/customers/customers.module';
import { DeliveryModule } from './modules/delivery/delivery.module';
import { PaymentsModule } from './modules/payments/payments.module';
import { OrdersModule } from './modules/orders/orders.module';
import { PromotionsModule } from './modules/promotions/promotions.module';
import { PurchasingModule } from './modules/purchasing/purchasing.module';
import { SuppliersModule } from './modules/suppliers/suppliers.module';
import { UsersModule } from './modules/users/users.module';
import { PrismaModule } from './prisma/prisma.module';

@Module({
  imports: [
    AppConfigModule,
    LoggerModule.forRoot(loggerParams(loadConfig())),
    ThrottlerModule.forRoot([{ name: 'default', ttl: 60_000, limit: 300 }]),
    PrismaModule,
    PlatformModule,
    AuditModule,
    UsersModule,
    StoresModule,
    AuthModule,
    ProfileModule,
    CatalogModule,
    ProductsModule,
    InventoryModule,
    SuppliersModule,
    PurchasingModule,
    CustomersModule,
    PromotionsModule,
    OrdersModule,
    PaymentsModule,
    DeliveryModule,
    StatisticsModule,
    ShiftsModule,
    UploadsModule,
    HealthModule,
  ],
  providers: [
    { provide: APP_INTERCEPTOR, useClass: TenantInterceptor },
    { provide: APP_GUARD, useClass: IpThrottlerGuard },
    { provide: APP_GUARD, useClass: CsrfGuard },
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
  ],
})
export class AppModule {}
