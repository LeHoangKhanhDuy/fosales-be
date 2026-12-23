import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { PlanDto, SubscriptionDto } from './platform.dto';

export async function requireActivePlan(tx: Prisma.TransactionClient, name: string) {
  const rows = await tx.$queryRaw<
    { id: string }[]
  >`SELECT id FROM service_plans WHERE name=${name} AND active FOR SHARE`;
  if (!rows.length)
    throw new BadRequestException('Gói dịch vụ không tồn tại hoặc đã ngừng cung cấp');
}

@Injectable()
export class PlansService {
  constructor(private readonly db: PrismaService) {}

  list() {
    return this.db.servicePlan.findMany({
      orderBy: { name: 'asc' },
      include: { _count: { select: { companies: { where: { cancelled: false } } } } },
    });
  }

  async save(data: PlanDto, id?: string) {
    try {
      return id
        ? await this.db.servicePlan.update({ where: { id }, data })
        : await this.db.servicePlan.create({ data });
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
      await requireActivePlan(tx, plan);
      const end = new Date(expires);
      const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' }).format(
        new Date(),
      );
      if (expires < today) throw new BadRequestException('Ngày hết hạn không được trước hôm nay');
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
