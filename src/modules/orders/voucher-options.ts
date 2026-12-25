import { AppException } from '../../common/app-exception';
import { type PromotionRow, toVoucher } from '../promotions/promotion.mapper';
import { PromotionErrors } from '../promotions/promotions.errors';
import { calcDiscount, isUsedUp } from '../promotions/promotions.utils';
import { evaluateVoucher } from '../promotions/voucher.service';
import type { Priced } from './pricing.service';

export function rankVouchers(cart: Priced, rows: PromotionRow[], counts: Map<string, number>) {
  const { subtotal, productDiscount, total } = cart.totals;
  const subtotalAfterItems = subtotal - productDiscount;
  const context = {
    subtotalAfterItems,
    lines: cart.lines.map((line) => ({ ...line, discount: line.productDiscount })),
    orderPromo: cart.promotions.find((p) => p.kind === 'order'),
  };
  return rows
    .filter((row) => row.voucherMode !== 'private' && !isUsedUp(row))
    .map((row) => {
      const voucher = toVoucher(row);
      try {
        if (row.perCustomerLimit) {
          if (!cart.customer) throw PromotionErrors.voucherMemberOnly();
          if ((counts.get(row.id) ?? 0) >= row.perCustomerLimit)
            throw PromotionErrors.voucherCustomerLimit(row.perCustomerLimit);
        }
        const result = evaluateVoucher(row, context);
        const base = result.dropOrderPromo
          ? subtotalAfterItems
          : subtotalAfterItems - cart.totals.orderDiscount;
        const member = cart.member ? calcDiscount(base, 'percent', cart.member.discountPercent) : 0;
        const savings = Math.max(0, total - Math.max(0, base - member - result.discount));
        return {
          ...voucher,
          savings,
          reason: savings ? null : 'Không giảm thêm so với ưu đãi hiện tại',
        };
      } catch (error) {
        if (!(error instanceof AppException)) throw error;
        return { ...voucher, savings: 0, reason: error.body.message };
      }
    })
    .sort(
      (a, b) =>
        b.savings - a.savings ||
        Number(b.voucherMode === 'auto') - Number(a.voucherMode === 'auto'),
    );
}
