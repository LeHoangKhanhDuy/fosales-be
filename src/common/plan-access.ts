import { AppException } from './app-exception';
export const planFeatures = [
  'delivery',
  'purchasing',
  'receiving',
  'suggestions',
  'promotions',
  'membership',
  'shifts',
  'reports',
  'display',
  'ai',
  'export',
] as const;
export function hasQr(methods?: string[]) {
  return !methods || methods.some((m) => m === 'transfer' || m === 'ewallet');
}
type Feature = (typeof planFeatures)[number];
const modules: Record<string, Feature> = {
  deliveries: 'delivery',
  membership: 'membership',
  promotions: 'promotions',
  shifts: 'shifts',
  statistics: 'reports',
  'goods-receipts': 'receiving',
};

export function checkAccess(
  disabled: string[],
  url: string,
  method: string,
  body: unknown,
  query: unknown,
) {
  if (!disabled.length) return;
  const [root, action, op] = url.replace(/^\/(api\/)?/, '').split('/');
  function requireFeature(key: Feature) {
    if (disabled.includes(key))
      throw new AppException(403, 'FEATURE_DISABLED', 'Gói dịch vụ chưa hỗ trợ tính năng này');
  }
  if (modules[root]) requireFeature(modules[root]);
  if (root === 'customers' && op === 'points') requireFeature('membership');
  if (root === 'purchase-orders') {
    const params = query as { receivingOnly?: string; scope?: string } | undefined;
    if (action === 'order-products' && params?.scope !== 'all') requireFeature('suggestions');
    if (
      (!action && method === 'GET' && params?.receivingOnly === 'true') ||
      action === 'receiving' ||
      op === 'receive' ||
      op === 'receiving'
    )
      requireFeature('receiving');
    else if (method === 'GET' && action?.startsWith(':') && !disabled.includes('receiving')) return;
    else {
      requireFeature('purchasing');
      if (action === 'suggestions') requireFeature('suggestions');
    }
  }
  if (root === 'orders' && method === 'POST' && body && typeof body === 'object') {
    if ('voucherCode' in body && body.voucherCode) requireFeature('promotions');
    if ('redeemPoints' in body && body.redeemPoints) requireFeature('membership');
  }
}
