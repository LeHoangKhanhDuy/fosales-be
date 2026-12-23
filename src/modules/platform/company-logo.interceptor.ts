import '@fastify/multipart';
import {
  BadRequestException,
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { ImageProcessor, MAX_IMAGE_BYTES } from '../uploads/image-processor.service';
import { UploadErrors } from '../uploads/uploads.errors';

export type CompanyRequest = FastifyRequest & { companyLogo?: Uint8Array<ArrayBuffer> };

@Injectable()
export class CompanyLogoInterceptor implements NestInterceptor {
  constructor(private readonly images: ImageProcessor) {}

  async intercept(context: ExecutionContext, next: CallHandler) {
    const req = context.switchToHttp().getRequest<CompanyRequest>();
    if (!req.isMultipart()) return next.handle();

    let data: unknown;
    let logo: Buffer | undefined;
    try {
      for await (const part of req.parts({
        limits: { files: 1, fields: 1, parts: 3, fileSize: MAX_IMAGE_BYTES + 1 },
      })) {
        if (part.type === 'file' && part.fieldname === 'logo') {
          logo = await part.toBuffer();
          if (part.file.truncated || logo.length > MAX_IMAGE_BYTES) throw UploadErrors.tooLarge();
        } else if (
          part.type === 'field' &&
          part.fieldname === 'company' &&
          typeof part.value === 'string'
        ) {
          data = JSON.parse(part.value);
        } else throw new BadRequestException('Trường tải lên không hợp lệ');
      }
    } catch (error) {
      const code = (error as { code?: string }).code;
      if (code === 'FST_REQ_FILE_TOO_LARGE') throw UploadErrors.tooLarge();
      if (error instanceof SyntaxError || code?.startsWith('FST_'))
        throw new BadRequestException('Dữ liệu công ty không hợp lệ');
      throw error;
    }
    if (!logo) throw UploadErrors.missingFile();
    if (!data || typeof data !== 'object' || Array.isArray(data))
      throw new BadRequestException('Thiếu thông tin công ty');
    req.body = data;
    req.companyLogo = new Uint8Array(await this.images.toWebp(logo));
    return next.handle();
  }
}
