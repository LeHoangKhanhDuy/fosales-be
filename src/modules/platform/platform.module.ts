import { AuthModule } from '../auth/auth.module';
import { ImageProcessor } from '../uploads/image-processor.service';
import { CompanyLogoInterceptor } from './company-logo.interceptor';
import { PlansService } from './plans.service';
import { Module } from '@nestjs/common';
import { PlatformController } from './platform.controller';
import { PlatformService } from './platform.service';

@Module({
  imports: [AuthModule],
  controllers: [PlatformController],
  providers: [PlatformService, PlansService, ImageProcessor, CompanyLogoInterceptor],
})
export class PlatformModule {}
