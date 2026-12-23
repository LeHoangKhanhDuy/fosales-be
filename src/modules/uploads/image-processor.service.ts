import { Injectable } from '@nestjs/common';
import sharp from 'sharp';
import { UploadErrors } from './uploads.errors';

export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const MAX_EDGE = 800;
const QUALITY = 82;

const SIGNATURES: { type: string; matches: (b: Buffer) => boolean }[] = [
  {
    type: 'png',
    matches: (b) =>
      b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  },
  { type: 'jpeg', matches: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  {
    type: 'gif',
    matches: (b) => ['GIF87a', 'GIF89a'].includes(b.subarray(0, 6).toString('latin1')),
  },
  {
    type: 'webp',
    matches: (b) =>
      b.subarray(0, 4).toString('latin1') === 'RIFF' &&
      b.subarray(8, 12).toString('latin1') === 'WEBP',
  },
];

export function detectImageType(buffer: Buffer) {
  return SIGNATURES.find((signature) => signature.matches(buffer))?.type ?? null;
}

@Injectable()
export class ImageProcessor {
  async toWebp(input: Buffer) {
    if (!detectImageType(input)) throw UploadErrors.invalidImage();
    try {
      return await sharp(input, { failOn: 'error', limitInputPixels: 40_000_000 })
        .rotate()
        .resize({ width: MAX_EDGE, height: MAX_EDGE, fit: 'inside', withoutEnlargement: true })
        .webp({ quality: QUALITY })
        .toBuffer();
    } catch {
      throw UploadErrors.invalidImage();
    }
  }
}
