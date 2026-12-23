import { BadRequestException, Injectable } from '@nestjs/common';
import type { AuthUser } from '../../common/auth-user';
import { PrismaService } from '../../prisma/prisma.service';
import { orderStatsSql, type StatsRow } from '../orders/orders.query';
import { vnDay, VN_OFFSET_MS } from '../orders/orders.utils';
import { Prisma } from '@prisma/client';
import { RevenueQueryDto, RevenueReportQuery } from './revenue-query.dto';

@Injectable()
export class StatisticsService {
  constructor(private readonly prisma: PrismaService) {}

  async report(user: AuthUser, query: RevenueReportQuery) {
    const { from, to } = this.bounds(query);
    const end = query.endDate ? new Date(Date.parse(query.endDate) + 86400000 - VN_OFFSET_MS) : to;
    if (end <= from) throw new BadRequestException('Ngày kết thúc phải từ ngày bắt đầu trở đi');
    const storeId = user.role === 'admin' ? query.storeId : user.storeId;
    const scope = (
      start: Date,
      stop: Date,
    ) => Prisma.sql`o.created_at >= ${start} AND o.created_at < ${stop}
      AND o.status IN ('completed','partially_refunded','refunded')
      ${storeId ? Prisma.sql`AND o.store_id = ${storeId}::uuid` : Prisma.empty}
      ${query.channel ? Prisma.sql`AND o.channel = ${query.channel}` : Prisma.empty}`;
    const [buckets, products, stores, previous, paymentMethods] = await this.prisma.$transaction(
      [
        this.prisma.$queryRaw`WITH sales AS (
        SELECT o.*, o.created_at + interval '7 hours' AS local_time,
          COALESCE((SELECT SUM(l.cost_price::bigint * (l.quantity - l.returned_qty))
                    FROM order_lines l WHERE l.order_id = o.id),0) AS cost
        FROM orders o WHERE ${scope(from, end)}
      )
      SELECT to_char(local_time,'YYYY-MM-DD') AS day, extract(hour FROM local_time)::int AS hour, channel,
        COUNT(*) FILTER (WHERE status <> 'refunded')::int AS orders,
        SUM(total - refunded_total)::float8 AS revenue,
        SUM(product_discount + order_discount + member_discount + voucher_discount)::float8 AS discount,
        SUM(total - refunded_total - cost)::float8 AS profit
      FROM sales GROUP BY 1,2,3 ORDER BY 1,2,3`,
        this.prisma
          .$queryRaw`SELECT l.product_id AS id, (array_agg(l.name ORDER BY o.created_at DESC))[1] AS name,
        max(l.barcode) AS barcode, max(p.image) AS image, SUM(l.net_amount - l.refunded_amount)::float8 AS revenue
        FROM orders o JOIN order_lines l ON l.order_id=o.id LEFT JOIN products p ON p.id=l.product_id
        WHERE ${scope(from, end)} GROUP BY l.product_id HAVING SUM(l.net_amount - l.refunded_amount)>0
        ORDER BY revenue DESC, l.product_id LIMIT 5`,
        this.prisma.store.findMany({
          where: user.role === 'admin' ? { companyId: user.companyId ?? null } : { id: user.storeId },
          select: { id: true, name: true },
          orderBy: { name: 'asc' },
        }),
        this.prisma.$queryRaw<{ revenue: number; orders: number }[]>`SELECT
        COALESCE(SUM(o.total-o.refunded_total),0)::float8 AS revenue,
        COUNT(*) FILTER (WHERE o.status <> 'refunded')::int AS orders
        FROM orders o WHERE ${scope(new Date(2 * from.getTime() - end.getTime()), from)}`,
        this.prisma.$queryRaw<{ method: string; revenue: number }[]>`
          WITH scoped_orders AS (
            SELECT o.id, COALESCE((
              SELECT SUM(r.cash_refund) FROM return_receipts r WHERE r.order_id = o.id
            ), 0) AS refunded
            FROM orders o WHERE ${scope(from, end)}
          ), paid AS (
            SELECT o.id, o.refunded, p.method, SUM(p.amount)::numeric AS amount
            FROM scoped_orders o JOIN order_payments p ON p.order_id = o.id
            WHERE p.status = 'confirmed' AND p.method IN ('cash', 'transfer', 'card', 'ewallet')
            GROUP BY o.id, o.refunded, p.method
          ), shares AS (
            SELECT *, SUM(amount) OVER (PARTITION BY id) AS total,
              SUM(amount) OVER (PARTITION BY id ORDER BY method) AS cumulative
            FROM paid WHERE amount > 0
          )
          SELECT method::text AS method, SUM(
            ROUND(GREATEST(total - refunded, 0) * cumulative / total)
            - ROUND(GREATEST(total - refunded, 0) * (cumulative - amount) / total)
          )::float8 AS revenue
          FROM shares GROUP BY method`,
      ],
      { isolationLevel: 'RepeatableRead' },
    );
    return { from, to: end, buckets, products, stores, paymentMethods, previous: previous[0] };
  }

  private bounds({ period, date = vnDay(new Date()) }: RevenueQueryDto) {
    const start = new Date(date + 'T00:00:00Z');
    const months = { day: 0, month: 1, quarter: 3, year: 12 }[period];
    if (months) start.setUTCMonth(Math.floor(start.getUTCMonth() / months) * months, 1);
    const end = new Date(start);
    if (months) end.setUTCMonth(start.getUTCMonth() + months);
    else end.setUTCDate(start.getUTCDate() + 1);
    const from = new Date(start.getTime() - VN_OFFSET_MS);
    const to = new Date(end.getTime() - VN_OFFSET_MS);
    return { from, to };
  }

  async revenue(user: AuthUser, query: RevenueQueryDto) {
    const { from, to } = this.bounds(query);
    const { period } = query;
    const storeId = user.role === 'admin' ? null : user.storeId;
    const [row] = await this.prisma.$queryRaw<StatsRow[]>(orderStatsSql(storeId, from, to));
    return { period, from, to, revenue: Number(row.revenue) };
  }
}
