import { Prisma, type PurchaseOrderStatus } from '@prisma/client';
import { escapeLike } from '../products/products.utils';
import { searchTerm } from '../suppliers/suppliers.utils';
import { toNameKey } from '../../common/utils/text';
import type { OrderProductsQueryDto, PurchaseTab } from './dto/purchase-query.dto';
import { vnToday } from './purchasing.utils';

export interface PurchaseFilter {
  storeId: string;
  receivingOnly?: boolean;
  keyword?: string;
  supplierId?: string;
  overdue?: boolean;
  from?: string;
  to?: string;
}

export interface TabCountsRow {
  total: number;
  open: number;
  all: number;
  draft: number;
  ordered: number;
  partial: number;
  completed: number;
  cancelled: number;
}

export interface SuggestionRow {
  id: string;
  total: number;
  isPreferred: boolean;
  stock: number;
  minStock: number;
  supplierId: string;
  supplierName: string;
  unitCost: number;
  minOrderQty: number;
  packSize: number;
}

const TABS: Record<PurchaseTab, Prisma.Sql> = {
  open: Prisma.sql`po.status IN ('ordered', 'receiving', 'partial')`,
  all: Prisma.sql`TRUE`,
  draft: Prisma.sql`po.status = 'draft'`,
  ordered: Prisma.sql`po.status IN ('ordered', 'receiving')`,
  partial: Prisma.sql`po.status = 'partial'`,
  completed: Prisma.sql`po.status = 'completed'`,
  cancelled: Prisma.sql`po.status = 'cancelled'`,
};

const overdueSql = () =>
  Prisma.sql`(po.status IN ('ordered', 'partial') AND po.expected_date < ${vnToday()}::date)`;

function where(filter: PurchaseFilter) {
  const conditions = [Prisma.sql`po.store_id = ${filter.storeId}::uuid`];
  if (filter.receivingOnly) {
    conditions.push(Prisma.sql`(po.status = 'receiving' OR EXISTS (
      SELECT 1 FROM goods_receipts r WHERE r.po_id = po.id
    ))`);
  }
  if (filter.supplierId) conditions.push(Prisma.sql`po.supplier_id = ${filter.supplierId}::uuid`);
  if (filter.overdue) conditions.push(overdueSql());
  if (filter.from) conditions.push(Prisma.sql`po.created_at >= ${new Date(filter.from)}`);
  if (filter.to) conditions.push(Prisma.sql`po.created_at < ${new Date(filter.to)}`);
  const keyword = filter.keyword?.trim();
  if (keyword) {
    const code = `%${escapeLike(keyword.toLowerCase())}%`;
    const supplier = searchTerm(keyword);
    const product = toNameKey(keyword);
    conditions.push(Prisma.sql`(
      lower(po.code) LIKE ${code}
      ${supplier ? Prisma.sql`OR EXISTS (SELECT 1 FROM suppliers s WHERE s.id = po.supplier_id AND s.search_key LIKE ${`%${escapeLike(supplier)}%`})` : Prisma.empty}
      ${product ? Prisma.sql`OR EXISTS (SELECT 1 FROM purchase_order_items i JOIN products p ON p.id = i.product_id WHERE i.po_id = po.id AND p.search_key LIKE ${`%${escapeLike(product)}%`})` : Prisma.empty}
    )`);
  }
  return Prisma.join(conditions, ' AND ');
}

export const purchasePageSql = (
  filter: PurchaseFilter,
  tab: PurchaseTab,
  take: number,
  skip: number,
) =>
  Prisma.sql`
    SELECT po.id, rs.data->>'step' AS "receivingStep" FROM purchase_orders po
    LEFT JOIN receiving_sessions rs ON rs.po_id = po.id
    WHERE ${where(filter)} AND ${TABS[tab]}
    ORDER BY ${tab === 'open' ? Prisma.sql`po.expected_date ASC, po.created_at ASC` : Prisma.sql`po.created_at DESC`}, po.id
    LIMIT ${take} OFFSET ${skip}`;

export const purchaseTabCountsSql = (filter: PurchaseFilter, tab: PurchaseTab) => Prisma.sql`
  SELECT
    (count(*) FILTER (WHERE ${TABS[tab]}))::int AS total,
    (count(*) FILTER (WHERE ${TABS.open}))::int AS open,
    count(*)::int AS "all",
    (count(*) FILTER (WHERE ${TABS.draft}))::int AS draft,
    (count(*) FILTER (WHERE ${TABS.ordered}))::int AS ordered,
    (count(*) FILTER (WHERE ${TABS.partial}))::int AS partial,
    (count(*) FILTER (WHERE ${TABS.completed}))::int AS completed,
    (count(*) FILTER (WHERE ${TABS.cancelled}))::int AS cancelled
  FROM purchase_orders po
  WHERE ${where(filter)}`;

export const purchaseSummarySql = (storeId: string) => Prisma.sql`
  SELECT
    (count(*) FILTER (WHERE ${TABS.open}))::int AS open,
    (count(*) FILTER (WHERE ${overdueSql()}))::int AS overdue,
    (count(*) FILTER (WHERE po.status = 'receiving'))::int AS receiving,
    (count(*) FILTER (WHERE ${TABS.draft}))::int AS draft
  FROM purchase_orders po
  WHERE po.store_id = ${storeId}::uuid`;

export const suggestionsSql = (
  storeId: string,
  supplierId: string | undefined,
  limit: number,
  picker?: OrderProductsQueryDto,
) => {
  const term = picker?.keyword;
  const pattern = term ? '%' + escapeLike(term) + '%' : '';
  return Prisma.sql`
  SELECT ${picker ? Prisma.sql`count(*) OVER()::int AS total,` : Prisma.empty} p.id, COALESCE(ps.quantity, 0)::int AS stock, p.min_stock AS "minStock", offer.*
  FROM products p
  LEFT JOIN product_stocks ps ON ps.product_id = p.id AND ps.store_id = ${storeId}::uuid
  ${picker && !supplierId ? Prisma.sql`LEFT` : Prisma.empty} JOIN LATERAL (
    SELECT sp.is_preferred AS "isPreferred", sp.supplier_id AS "supplierId", s.name AS "supplierName",
      sp.unit_cost AS "unitCost", sp.pack_size AS "packSize", sp.min_order_qty AS "minOrderQty"
    FROM supplier_products sp JOIN suppliers s ON s.id=sp.supplier_id
    WHERE sp.product_id=p.id AND sp.is_active AND s.status='active'
      ${supplierId ? Prisma.sql`AND sp.supplier_id = ${supplierId}::uuid` : Prisma.empty}
    ORDER BY sp.is_preferred DESC, sp.unit_cost, s.code
    LIMIT 1
  ) offer ON TRUE
  WHERE p.deleted_at IS NULL AND p.status='active' 
  ${picker?.scope === 'all' ? Prisma.empty : Prisma.sql`AND COALESCE(ps.quantity,0)<=p.min_stock`}
  ${term ? Prisma.sql`AND (p.search_key LIKE ${'%' + escapeLike(toNameKey(term)) + '%'} OR p.barcode ILIKE ${pattern} OR p.sku ILIKE ${pattern})` : Prisma.empty}
  ORDER BY (COALESCE(ps.quantity, 0) <= 0) DESC,
    COALESCE(ps.quantity, 0)::float / GREATEST(p.min_stock, 1) ASC, p.name ASC, p.id
  LIMIT ${limit} OFFSET ${picker ? (picker.page - 1) * limit : 0}`;
};

export interface LockedOrder {
  lastDraftVersion: number;
  id: string;
  code: string;
  status: PurchaseOrderStatus;
  supplierId: string;
  discount: number;
  expectedDate: Date;
}

export async function lockOrder(tx: Prisma.TransactionClient, storeId: string, id: string) {
  const [row] = await tx.$queryRaw<LockedOrder[]>`
    SELECT last_draft_version AS "lastDraftVersion", id, code, status, supplier_id AS "supplierId", discount, expected_date AS "expectedDate"
    FROM purchase_orders
    WHERE id = ${id}::uuid AND store_id = ${storeId}::uuid
    FOR UPDATE`;
  return row;
}
