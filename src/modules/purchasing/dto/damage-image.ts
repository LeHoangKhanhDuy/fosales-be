// Matches a WebP URL returned by the local or S3 upload driver.
export const DAMAGE_IMAGE_URL = /^(?:\/api\/uploads\/files\/|https?:\/\/[^\s?#]+\/products\/)[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\.webp$/i;
