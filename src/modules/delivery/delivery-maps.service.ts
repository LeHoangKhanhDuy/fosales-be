import { Injectable } from '@nestjs/common';
import { config as readEnv } from 'dotenv';
import { createHmac } from 'node:crypto';
import type { DeliveryRate } from '@prisma/client';
import { AppException } from '../../common/app-exception';
import { AppConfig } from '../../config/app-config';

type Point = [number, number];
interface Place {
  lon: number;
  lat: number;
  formatted: string;
  result_type: string;
}
interface Route {
  properties: { distance: number; time: number };
  geometry: { coordinates: Point[][] };
}
export interface RouteProof {
  meters: number;
  expires: number;
  signature: string;
}
export function shippingFee(rate: Pick<DeliveryRate, 'price' | 'freeMeters'>, meters: number) {
  const billableKm = Math.floor(Math.max(0, meters - rate.freeMeters) / 1000);
  return billableKm * rate.price;
}
const unavailable = () =>
  new AppException(
    503,
    'MAP_UNAVAILABLE',
    'Không tải được bản đồ. Kiểm tra khóa Geoapify, hạn mức và kết nối rồi thử lại.',
  );
@Injectable()
export class DeliveryMaps {
  private readonly key: string | undefined;

  constructor(private readonly config: AppConfig) {
    const local = config.isDevelopment
      ? readEnv({ path: '.env.local', processEnv: {} }).parsed
      : undefined;
    this.key = (local?.GEOAPIFY_API_KEY ?? process.env.GEOAPIFY_API_KEY)?.trim();
  }
  get configured() {
    return !!this.key;
  }

  private async request(path: string, params: Record<string, string>) {
    if (!this.key)
      throw new AppException(503, 'MAP_KEY', 'Chưa cấu hình GEOAPIFY_API_KEY trên máy chủ.');
    const url = new URL('https://' + path);
    url.search = new URLSearchParams({ ...params, apiKey: this.key }).toString();
    const response = await fetch(url, { signal: AbortSignal.timeout(9000) }).catch(() => {
      throw unavailable();
    });
    if (response.status === 401 || response.status === 403)
      throw new AppException(
        503,
        'MAP_ACCESS',
        'Geoapify từ chối truy cập. Kiểm tra khóa API và giới hạn IP.',
      );
    if (response.status === 429)
      throw new AppException(
        503,
        'MAP_LIMIT',
        'Đã vượt hạn mức bản đồ Geoapify. Vui lòng thử lại sau.',
      );
    if (!response.ok) throw unavailable();
    return response;
  }

  private async locate(text: string, which: string) {
    const res = await this.request('api.geoapify.com/v1/geocode/search', {
      text,
      filter: 'countrycode:vn',
      limit: '1',
      format: 'json',
      lang: 'vi',
    });
    const place = ((await res.json()) as { results: Place[] }).results?.[0];
    if (
      !place ||
      !Number.isFinite(place.lat) ||
      !Number.isFinite(place.lon) ||
      ['country', 'state', 'city', 'county', 'postcode', 'district', 'suburb'].includes(
        place.result_type,
      )
    )
      throw new AppException(
        400,
        'ADDRESS_UNKNOWN',
        'Chưa tìm được địa chỉ ' + which + '. Vui lòng ghi rõ số nhà, đường và tỉnh thành.',
      );
    return place;
  }

  private sign(
    rate: DeliveryRate,
    origin: string,
    address: string,
    meters: number,
    expires: number,
  ) {
    return createHmac('sha256', this.config.jwtSecret)
      .update(
        JSON.stringify([
          'delivery-v2',
          rate.storeId,
          rate.price,
          rate.freeMeters,
          origin,
          address,
          meters,
          expires,
        ]),
      )
      .digest('hex');
  }
  verify(rate: DeliveryRate, origin: string, address: string, proof: RouteProof) {
    if (
      proof.expires < Date.now() ||
      proof.signature !== this.sign(rate, origin, address, proof.meters, proof.expires)
    )
      throw new AppException(
        409,
        'STALE_ROUTE',
        'Báo phí đã thay đổi hoặc hết hạn. Hãy tính lại lộ trình.',
      );
    return shippingFee(rate, proof.meters);
  }
  async quote(rate: DeliveryRate, origin: string, address: string) {
    const [a, b] = await Promise.all([
      this.locate(origin, 'cửa hàng'),
      this.locate(address, 'người nhận'),
    ]);
    const res = await this.request('api.geoapify.com/v1/routing', {
      waypoints: [a, b].map((p) => p.lat + ',' + p.lon).join('|'),
      mode: 'motorcycle',
      units: 'metric',
    });
    const route = ((await res.json()) as { features: Route[] }).features?.[0];
    const points = route?.geometry?.coordinates.flat();
    if (
      !route ||
      !points?.length ||
      !Number.isFinite(route.properties.distance) ||
      !Number.isFinite(route.properties.time)
    )
      throw new AppException(400, 'NO_ROUTE', 'Không tìm thấy đường đi. Hãy kiểm tra lại địa chỉ.');
    const meters = Math.round(route.properties.distance);
    const expires = Date.now() + 900000;
    const signature = this.sign(rate, origin, address, meters, expires);
    const step = Math.ceil(points.length / 180);
    const line = points
      .filter((_, i) => i % step === 0 || i === points.length - 1)
      .flat()
      .map((n) => n.toFixed(6))
      .join(',');
    const map = await this.request('maps.geoapify.com/v1/staticmap', {
      style: 'osm-bright',
      format: 'png',
      width: '800',
      height: '380',
      marker:
        'lonlat:' +
        a.lon +
        ',' +
        a.lat +
        ';color:#ec5f0a|lonlat:' +
        b.lon +
        ',' +
        b.lat +
        ';color:#2563eb',
      geometry: 'polyline:' + line + ';linecolor:#2563eb;linewidth:5',
    });
    if (!map.headers.get('content-type')?.startsWith('image/png')) throw unavailable();
    return {
      meters,
      expires,
      signature,
      rate: { price: rate.price, freeMeters: rate.freeMeters },
      origin: a.lat + ',' + a.lon,
      destination: b.lat + ',' + b.lon,
      minutes: Math.ceil(route.properties.time / 60),
      fee: shippingFee(rate, meters),
      start: a.formatted,
      end: b.formatted,
      image: 'data:image/png;base64,' + Buffer.from(await map.arrayBuffer()).toString('base64'),
    };
  }
}
