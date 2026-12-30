import { Module } from '@nestjs/common';
import { StoresModule } from '../stores/stores.module';
import { BanksService } from './banks.service';
import { PaymentsController } from './payments.controller';
import { PaymentsService } from './payments.service';

@Module({
  imports: [StoresModule],
  controllers: [PaymentsController],
  providers: [BanksService, PaymentsService],
})
export class PaymentsModule {}
