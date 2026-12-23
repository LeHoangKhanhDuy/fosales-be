import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { ImageProcessor } from './image-processor.service';
import { StorageService } from './storage.service';
import { UploadsController } from './uploads.controller';

@Module({
  imports: [AuditModule],
  controllers: [UploadsController],
  providers: [ImageProcessor, StorageService],
})
export class UploadsModule {}
