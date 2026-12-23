import { AppException } from '../../common/app-exception';

const denominations = new Set([
  '500000',
  '200000',
  '100000',
  '50000',
  '20000',
  '10000',
  '5000',
  '2000',
  '1000',
]);

export function cashTotal(counts: Record<string, number>) {
  let total = 0;
  for (const [key, quantity] of Object.entries(counts)) {
    if (
      !denominations.has(key) ||
      !Number.isInteger(quantity) ||
      quantity < 0 ||
      quantity > 99999
    ) {
      throw new AppException(400, 'INVALID_CASH_COUNT', 'Mệnh giá hoặc số lượng không hợp lệ');
    }
    total += Number(key) * quantity;
  }
  return total;
}
