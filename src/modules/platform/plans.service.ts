import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { PlanDto, SubscriptionDto } from './platform.dto';

export function period(startDate?: string, expires?: string) {
  if (!startDate || !expires || expires < startDate)
    throw new BadRequestException('Vui lòng chọn ngày bắt đầu và ngày kết thúc hợp lệ');
  return { startDate: new Date(startDate), expires: new Date(expires) };
}

export async function requireActivePlan(tx: Prisma.TransactionClient, name: string, expires: Date) {
  if (Date.now() >= expires.getTime() + 17 * 3600000)
    throw new BadRequestException('Ngày kết thúc không được trước hôm nay');
  const rows = await tx.$queryRaw<
    { id: string }[]
  >`SELECT id FROM service_plans WHERE name=${name} AND active AND billing_cycle IS NOT NULL FOR SHARE`;
  if (!rows.length) throw new BadRequestException('Gói đã ngừng cung cấp hoặc chưa cấu hình');
}

@Injectable()
export class PlansService {
  constructor(private readonly db: PrismaService) {}

  async list() {
    const plans = await this.db.servicePlan.findMany({
      orderBy: { name: 'asc' },
      include: { _count: { select: { companies: { where: { cancelled: false } } } } },
    });
    return plans;
  }

  async save(input: PlanDto, id?: string) {
    if (input.billingCycle !== 'free' && !input.price)
      throw new BadRequestException('Giá gói trả phí phải lớn hơn 0đ');
    const data = { ...input, price: input.billingCycle === 'free' ? 0 : input.price };
    try {
      const plan = id
        ? await this.db.servicePlan.update({ where: { id }, data })
        : await this.db.servicePlan.create({ data });
      return plan;
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError) {
        if (error.code === 'P2002') throw new ConflictException('Tên gói đã tồn tại');
        if (error.code === 'P2025') throw new NotFoundException('Không tìm thấy gói dịch vụ');
      }
      throw error;
    }
  }

  async cancel(id: string) {
    const result = await this.db.company.updateMany({
      where: { id, cancelled: false },
      data: { cancelled: true },
    });
    if (!result.count) throw new ConflictException('Công ty không tồn tại hoặc đã hủy gói');
    return { id };
  }

  renew(id: string, { plan, startDate, expires }: SubscriptionDto) {
    return this.db.$transaction(async (tx) => {
      const dates = period(startDate, expires);
      await requireActivePlan(tx, plan, dates.expires);
      const end = dates.expires;
      const result = await tx.company.updateMany({
        where: { id, OR: [{ cancelled: true }, { expires: { lt: end } }] },
        data: { plan, ...dates, cancelled: false },
      });
      if (!result.count)
        throw new ConflictException('Ngày hết hạn mới phải sau ngày hết hạn hiện tại');
      return { id };
    });
  }
}
