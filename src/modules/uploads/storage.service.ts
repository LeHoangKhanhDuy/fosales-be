import { createReadStream } from 'node:fs';
import { mkdir, stat, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { Injectable } from '@nestjs/common';
import { AppConfig } from '../../config/app-config';

export const LOCAL_FILES_PREFIX = '/api/uploads/files/';
export const LOCAL_FILE_NAME =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.webp$/;
export const CACHE_CONTROL = 'private, no-store';

@Injectable()
export class StorageService {
  private client?: S3Client;

  constructor(private readonly config: AppConfig) {}

  async put(
    companyId: string | null | undefined,
    name: string,
    body: Buffer,
    contentType: string,
  ): Promise<string> {
    const { driver, uploadDir, s3 } = this.config.storage;
    if (driver === 'local') {
      const dir = resolve(uploadDir, companyId ?? '.');
      await mkdir(dir, { recursive: true });
      await writeFile(join(dir, name), body);
      return `${LOCAL_FILES_PREFIX}${name}`;
    }
    const key = `products/${companyId ?? 'legacy'}/${name}`;
    await this.s3().send(
      new PutObjectCommand({
        Bucket: s3.bucket,
        Key: key,
        Body: body,
        ContentType: contentType,
        CacheControl: CACHE_CONTROL,
      }),
    );
    return `${LOCAL_FILES_PREFIX}${name}`;
  }

  async open(companyId: string | null | undefined, name: string) {
    const { driver, uploadDir, s3 } = this.config.storage;
    if (!LOCAL_FILE_NAME.test(name)) return null;
    if (driver !== 'local') {
      try {
        const file = await this.s3().send(
          new GetObjectCommand({
            Bucket: s3.bucket,
            Key: `products/${companyId ?? 'legacy'}/${name}`,
          }),
        );
        return file.Body && file.ContentLength
          ? { stream: file.Body, size: file.ContentLength }
          : null;
      } catch (error) {
        if (error instanceof Error && error.name === 'NoSuchKey') return null;
        throw error;
      }
    }
    const path = join(resolve(uploadDir, companyId ?? '.'), name);
    const info = await stat(path).catch(() => null);
    return info?.isFile() ? { stream: createReadStream(path), size: info.size } : null;
  }

  private s3() {
    const { endpoint, region, accessKeyId, secretAccessKey } = this.config.storage.s3;
    this.client ??= new S3Client({
      region,
      endpoint,
      forcePathStyle: !!endpoint,
      credentials: { accessKeyId, secretAccessKey },
    });
    return this.client;
  }
}
