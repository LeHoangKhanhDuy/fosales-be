import { OrdersModule } from '../orders/orders.module';
import { SepayService } from './sepay.service';
import { Module } from '@nestjs/common';
import { StoresModule } from '../stores/stores.module';
import { BanksService } from './banks.service';
import { PaymentsController } from './payments.controller';
import { PaymentsService } from './payments.service';

@Module({
  imports: [StoresModule, OrdersModule],
  controllers: [PaymentsController],
  providers: [SepayService, BanksService, PaymentsService],
})
export class PaymentsModule {}
