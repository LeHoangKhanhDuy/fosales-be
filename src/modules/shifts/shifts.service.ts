import { Injectable } from '@nestjs/common';
import type { AuthUser } from '../../common/auth-user';
import { AppException } from '../../common/app-exception';
import { PrismaService } from '../../prisma/prisma.service';
import { OpenShift, CashEntry, CashBreakdown, CountCash, ShiftFilter, Version } from './shift.dto';
import { cashTotal } from './cash-count';
import { report } from './shift-accounting';

const conflict = (message: string) => new AppException(409, 'SHIFT_CONFLICT', message);
const missing = () => new AppException(404, 'SHIFT_NOT_FOUND', 'Không tìm thấy ca làm việc');
const scope = (user: AuthUser) => ({
  storeId: user.storeId,
  cashierId: user.role === 'cashier' ? user.id : undefined,
});

type ShiftChange =
  | { action: 'approve'; body: Version }
  | { action: 'reserve'; body: CashBreakdown }
  | { action: 'entry'; body: CashEntry }
  | { action: 'close' | 'draft'; body: CountCash };

@Injectable()
export class ShiftsService {
  constructor(private readonly db: PrismaService) {}
  get(user: AuthUser, id?: string) {
    return this.db.$transaction(
      async (tx) => {
        const row = await tx.workShift.findFirst({
          where: id
            ? { ...scope(user), id }
            : { storeId: user.storeId, cashierId: user.id, closedAt: null },
          select: { id: true },
        });
        if (!row && id) throw missing();
        return row ? report(tx, row.id) : null;
      },
      { isolationLevel: 'RepeatableRead' },
    );
  }

  async list(user: AuthUser, q: ShiftFilter) {
    const start = q.date ? new Date(q.date + 'T00:00:00+07:00') : null;
    const filter = scope(user);
    const items = await this.db.workShift.findMany({
      where: {
        ...filter,
        cashierId: filter.cashierId ?? q.cashierId,
        openedAt: start ? { gte: start, lt: new Date(start.getTime() + 86400000) } : undefined,
        closedAt: q.status === 'open' ? null : q.status ? { not: null } : undefined,
        approvedAt: q.status === 'pending' ? null : undefined,
      },
      include: { cashier: { select: { name: true } } },
      orderBy: { number: 'desc' },
      take: 31,
      ...(q.cursor ? { cursor: { id: q.cursor }, skip: 1 } : {}),
    });
    const staff = await this.db.user.findMany({
      where: { storeId: user.storeId, id: filter.cashierId },
      select: { id: true, name: true },
      orderBy: { name: 'asc' },
    });
    return { items: items.slice(0, 30), staff, next: items.length > 30 ? items[29].id : null };
  }

  open(user: AuthUser, dto: OpenShift) {
    return this.db.$transaction(async (tx) => {
      const storeId = user.storeId;
      const register = dto.register.trim().replace(/\s+/g, ' ');
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'shift:' + storeId}))`;
      const active = await tx.workShift.findFirst({
        where: {
          storeId,
          closedAt: null,
          OR: [{ cashierId: user.id }, { register: { equals: register, mode: 'insensitive' } }],
        },
      });
      if (active) throw conflict('Nhân viên hoặc quầy đang có ca mở');
      const { cashFloat } = await tx.store.findUniqueOrThrow({
        where: { id: storeId },
        select: { cashFloat: true },
      });
      if (cashFloat === null)
        throw conflict(
          'Admin cần thiết lập mức tiền giữ trong két tại Cài đặt cửa hàng trước khi mở ca.',
        );
      const row = await tx.workShift.create({
        data: { storeId, register, opening: cashFloat, retained: cashFloat, cashierId: user.id },
      });
      return report(tx, row.id);
    });
  }

  change(user: AuthUser, id: string, { body, action }: ShiftChange) {
    return this.db.$transaction(async (tx) => {
      const result = await tx.workShift.updateMany({
        where: { ...scope(user), id, version: body.version },
        data: { version: { increment: 1 } },
      });
      if (!result.count)
        throw conflict('Ca đã thay đổi hoặc không còn khả dụng. Vui lòng tải lại.');
      const shift = await report(tx, id);
      if (action === 'approve') {
        if (!shift.closedAt || shift.approvedAt) throw conflict('Ca không chờ duyệt');
        await tx.workShift.update({
          where: { id },
          data: { approvedAt: new Date(), approvedBy: user.id },
        });
      } else {
        if (shift.closedAt) throw conflict('Ca đã đóng');
        if (action === 'entry') {
          if (!body.amount) throw conflict('Số tiền phải khác 0');
          await tx.shiftEntry.create({
            data: {
              shiftId: id,
              amount: body.amount,
              reason: body.reason.trim(),
              createdBy: user.id,
            },
          });
        } else if (action === 'reserve') {
          if (shift.reserveConfirmedAt) throw conflict('Tiền giữ trong két đã được chốt');
          if (cashTotal(body.counts) !== shift.retained)
            throw conflict('Số tiền đếm phải bằng mức giữ két của cửa hàng');
          await tx.workShift.update({
            where: { id },
            data: { reserveCounts: body.counts, reserveConfirmedAt: new Date(), counted: null },
          });
        } else {
          if (!shift.reserveConfirmedAt) throw conflict('Cần chốt tiền giữ trong két trước');
          const counted = shift.retained + cashTotal(body.counts);
          if (counted > 2147483647)
            throw new AppException(400, 'CASH_LIMIT', 'Tổng tiền vượt giới hạn cho phép');
          const note = body.note.trim();
          const close = action === 'close';
          if (close && shift.pending)
            throw conflict('Cần xử lý các đơn chờ thanh toán trước khi kết ca');
          if (close && counted !== shift.expected && !note)
            throw conflict('Hãy ghi lý do chênh lệch');
          const now = new Date();
          await tx.workShift.update({
            where: { id },
            data: {
              counted,
              withdrawalCounts: body.counts,
              note,
              ...(close
                ? {
                    closedAt: now,
                    closedBy: user.id,
                    approvedAt: counted === shift.expected ? now : null,
                  }
                : {}),
            },
          });
        }
      }
      return report(tx, id);
    });
  }
}
