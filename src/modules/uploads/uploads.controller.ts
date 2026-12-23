import '@fastify/multipart';
import { randomUUID } from 'node:crypto';
import { Controller, Get, Param, Post, Req, Res } from '@nestjs/common';
import {
  ApiBody,
  ApiConsumes,
  ApiCookieAuth,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiSecurity,
  ApiTags,
} from '@nestjs/swagger';
import { SkipThrottle, Throttle } from '@nestjs/throttler';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { AppException } from '../../common/app-exception';
import type { AuthUser } from '../../common/auth-user';
import { ACCESS_COOKIE } from '../../common/constants';
import { Client, CurrentUser, Roles } from '../../common/decorators/auth.decorators';
import { ApiErrors } from '../../common/decorators/api-errors.decorator';
import type { ClientInfo } from '../../common/http/client-info';
import { AuditService } from '../audit/audit.service';
import { ImageProcessor } from './image-processor.service';
import { CACHE_CONTROL, StorageService } from './storage.service';
import { UploadErrors } from './uploads.errors';

async function readUpload(req: FastifyRequest) {
  try {
    const file = await req.file();
    if (!file) throw UploadErrors.missingFile();
    return await file.toBuffer();
  } catch (error) {
    const code = (error as { code?: unknown }).code;
    if (code === 'FST_REQ_FILE_TOO_LARGE') throw UploadErrors.tooLarge();
    if (typeof code === 'string' && code.startsWith('FST_')) throw UploadErrors.missingFile();
    throw error;
  }
}

@ApiTags('uploads')
@ApiCookieAuth(ACCESS_COOKIE)
@ApiSecurity('csrf')
@Controller('uploads')
export class UploadsController {
  constructor(
    private readonly images: ImageProcessor,
    private readonly storage: StorageService,
    private readonly audit: AuditService,
  ) {}

  @Post('images')
  @Roles('admin', 'manager', 'cashier')
  @ApiErrors(400, 401, 403, 413)
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['file'],
      properties: { file: { type: 'string', format: 'binary' } },
    },
  })
  @ApiCreatedResponse({
    schema: {
      type: 'object',
      properties: { url: { type: 'string', example: '/api/uploads/files/3f1c….webp' } },
    },
  })
  async uploadImage(
    @Req() req: FastifyRequest,
    @CurrentUser() user: AuthUser,
    @Client() client: ClientInfo,
  ) {
    const original = await readUpload(req);
    const webp = await this.images.toWebp(original);
    const url = await this.storage.put(user.companyId, `${randomUUID()}.webp`, webp, 'image/webp');
    await this.audit.log('IMAGE_UPLOADED', client, {
      userId: user.id,
      meta: { url, originalBytes: original.length, bytes: webp.length },
    });
    return { url };
  }

  @SkipThrottle()
  @Get('files/:name')
  @ApiOkResponse({ description: 'Ảnh WebP đã tải lên' })
  async file(
    @CurrentUser() user: AuthUser,
    @Param('name') name: string,
    @Res() reply: FastifyReply,
  ) {
    const file = await this.storage.open(user.companyId, name);
    if (!file) throw new AppException(404, 'IMAGE_NOT_FOUND', 'Không tìm thấy ảnh');
    return reply
      .header('Content-Type', 'image/webp')
      .header('Content-Length', String(file.size))
      .header('Cache-Control', CACHE_CONTROL)
      .send(file.stream);
  }
}
