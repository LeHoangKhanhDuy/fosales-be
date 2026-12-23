import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { AuthModule } from '../auth/auth.module';
import { StoreAdministrationController } from './store-administration.controller';
import { StoreAdministrationService } from './store-administration.service';
import { StoresController } from './stores.controller';
import { StoresService } from './stores.service';

@Module({
  imports: [AuditModule, AuthModule],
  controllers: [StoresController, StoreAdministrationController],
  providers: [StoresService, StoreAdministrationService],
  exports: [StoresService],
})
export class StoresModule {}
