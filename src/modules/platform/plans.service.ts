import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { PlanDto, SubscriptionDto } from './platform.dto';

function serialize<T extends { startDate: Date | null; endDate: Date | null }>(plan: T) {
  return {
    ...plan,
    startDate: plan.startDate?.toISOString().slice(0, 10) ?? null,
    endDate: plan.endDate?.toISOString().slice(0, 10) ?? null,
  };
}

export async function requireActivePlan(
  tx: Prisma.TransactionClient,
  name: string,
  expires: string,
) {
  const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' }).format(
    new Date(),
  );
  if (expires < today) throw new BadRequestException('Ngày hết hạn không được trước hôm nay');
  const rows = await tx.$queryRaw<
    { id: string }[]
  >`SELECT id FROM service_plans WHERE name=${name} AND active
       AND start_date <= ${today}::date AND end_date >= ${expires}::date FOR SHARE`;
  if (!rows.length)
    throw new BadRequestException(
      'Gói chưa được cấu hình, đã ngừng cung cấp hoặc ngoài thời gian áp dụng',
    );
}

@Injectable()
export class PlansService {
  constructor(private readonly db: PrismaService) {}

  async list() {
    const plans = await this.db.servicePlan.findMany({
      orderBy: { name: 'asc' },
      include: { _count: { select: { companies: { where: { cancelled: false } } } } },
    });
    return plans.map(serialize);
  }

  async save(input: PlanDto, id?: string) {
    if (input.startDate > input.endDate)
      throw new BadRequestException('Ngày kết thúc phải từ ngày bắt đầu trở đi');
    const data = {
      ...input,
      startDate: new Date(input.startDate),
      endDate: new Date(input.endDate),
    };
    try {
      const plan = id
        ? await this.db.servicePlan.update({ where: { id }, data })
        : await this.db.servicePlan.create({ data });
      return serialize(plan);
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

  renew(id: string, { plan, expires }: SubscriptionDto) {
    return this.db.$transaction(async (tx) => {
      await requireActivePlan(tx, plan, expires);
      const end = new Date(expires);
      const result = await tx.company.updateMany({
        where: { id, OR: [{ cancelled: true }, { expires: { lt: end } }] },
        data: { plan, expires: end, cancelled: false },
      });
      if (!result.count)
        throw new ConflictException('Ngày hết hạn mới phải sau ngày hết hạn hiện tại');
      return { id };
    });
  }
}
