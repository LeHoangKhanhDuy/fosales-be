import { ImageProcessor } from '../uploads/image-processor.service';
import { CompanyLogoInterceptor } from './company-logo.interceptor';
import { Module } from '@nestjs/common';
import { PlatformController } from './platform.controller';
import { PlatformService } from './platform.service';

@Module({
  controllers: [PlatformController],
  providers: [PlatformService, ImageProcessor, CompanyLogoInterceptor],
})
export class PlatformModule {}
