import { Module } from '@nestjs/common';
import { OrdersModule } from '../orders/orders.module';
import { DeliveryController } from './delivery.controller';
import { DeliveryService } from './delivery.service';
import { DeliveryMaps } from './delivery-maps.service';
@Module({
  imports: [OrdersModule],
  controllers: [DeliveryController],
  providers: [DeliveryService, DeliveryMaps],
})
export class DeliveryModule {}
