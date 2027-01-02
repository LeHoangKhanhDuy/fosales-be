import { checkMethods } from '../payments/plan-methods';
import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { AuthUser } from '../../common/auth-user';
import type { ClientInfo } from '../../common/http/client-info';
import { AppException } from '../../common/app-exception';
import { PrismaService } from '../../prisma/prisma.service';
import { OrderCommandsService } from '../orders/order-commands.service';
import { DeliveryMaps } from './delivery-maps.service';
import { changed } from './delivery-order';
import type { DispatchDto, DraftDto, DriverDto, ListDto, TransitionDto } from './delivery.dto';

const invalid = (message: string) => new AppException(400, 'DELIVERY_INVALID', message);
type Tx = Prisma.TransactionClient;
@Injectable()
export class DeliveryService {
  constructor(
    private db: PrismaService,
    private maps: DeliveryMaps,
    private commands: OrderCommandsService,
  ) {}
  async setup(storeId: string, tx: Tx = this.db) {
    const [store, rate] = await Promise.all([
      tx.store.findUniqueOrThrow({
        where: { id: storeId },
        select: { name: true, address: true, code: true },
      }),
      tx.deliveryRate.findUnique({ where: { storeId } }),
    ]);
    return { store, rate, configured: this.maps.configured };
  }
  async quote(storeId: string, address: string) {
    const { store, rate } = await this.setup(storeId);
    if (!rate) throw invalid('Vui lòng cài đặt phí giao trước.');
    if (!store.address) throw invalid('Vui lòng cập nhật địa chỉ cửa hàng trong Cài đặt.');
    return this.maps.quote(rate, store.address, address);
  }
  async driver(storeId: string, data: DriverDto, id?: string) {
    try {
      if (!id) return await this.db.driver.create({ data: { ...data, storeId } });
      return await this.db.$transaction(async (tx) => {
        const saved = await tx.driver.updateMany({ where: { id, storeId }, data });
        if (!saved.count) throw invalid('Không tìm thấy tài xế');
        if (
          !data.active &&
          (await tx.delivery.count({
            where: { storeId, driverId: id, status: { in: ['assigned', 'delivering'] } },
          }))
        )
          throw invalid('Tài xế đang có đơn chưa giao xong.');
        return { id };
      });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002')
        throw invalid('Số điện thoại đã có trong đội tài xế.');
      throw err;
    }
  }
  async list(storeId: string, { page, status, keyword }: ListDto) {
    const contains = { contains: keyword, mode: 'insensitive' as const };
    const base: Prisma.DeliveryWhereInput = {
      storeId,
      ...(keyword
        ? {
            OR: [
              { order: { code: contains } },
              { driver: { name: contains } },
              ...['name', 'phone', 'address'].map((key) => ({
                payload: { path: [key], string_contains: keyword, mode: 'insensitive' as const },
              })),
            ],
          }
        : {}),
    };
    const where = { ...base, ...(status ? { status } : {}) };
    const [items, counts] = await Promise.all([
      this.db.delivery.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: 10,
        skip: (page - 1) * 10,
        include: {
          driver: true,
          order: {
            select: {
              code: true,
              total: true,
              lines: {
                select: { name: true, quantity: true, unit: true, isGift: true },
                orderBy: { lineNo: 'asc' },
              },
            },
          },
        },
      }),
      this.db.delivery.groupBy({ by: ['status'], where: base, _count: true }),
    ]);
    return {
      items,
      counts: Object.fromEntries(counts.map((c) => [c.status, c._count])),
      total: counts.reduce((s, c) => s + (!status || status === c.status ? c._count : 0), 0),
    };
  }
  private async save(
    tx: Tx,
    storeId: string,
    dto: DraftDto,
    link?: { orderId: string; meters: number; fee: number },
  ) {
    const { id, version, driverId, name, phone, address, note, channel, payment, items } = dto;
    if (!link) await checkMethods(tx, storeId, [payment]);
    if (driverId) {
      const [driver] = await tx.$queryRaw<
        { id: string }[]
      >`SELECT id FROM drivers WHERE id=${driverId}::uuid AND store_id=${storeId}::uuid AND active FOR SHARE`;
      if (!driver) throw invalid('Vui lòng chọn tài xế đang hoạt động.');
    }
    const data = {
      driverId,
      payload: {
        name,
        phone,
        address,
        note,
        channel,
        payment,
        items: items.map(({ productId, quantity }) => ({ productId, quantity })),
      },
      status: link ? 'assigned' : 'draft',
      ...link,
    };
    if (!version) {
      const inserted = await tx.delivery.createMany({
        data: [{ storeId, id, ...data }],
        skipDuplicates: true,
      });
      if (!inserted.count) throw changed();
    } else {
      const saved = await tx.delivery.updateMany({
        where: { storeId, id, status: 'draft', version },
        data: { ...data, version: { increment: 1 } },
      });
      if (!saved.count) throw changed();
    }
  }
  draft(storeId: string, dto: DraftDto) {
    if (!dto.name && !dto.address && !dto.phone && !dto.items.length && !dto.note)
      throw invalid('Vui lòng nhập thông tin hoặc chọn sản phẩm trước khi lưu nháp.');
    return this.db.$transaction(async (tx) => {
      await this.save(tx, storeId, dto);
      return { id: dto.id };
    });
  }
  async dispatch(user: AuthUser, dto: DispatchDto, client: ClientInfo) {
    const { storeId } = user;
    if (!dto.name || !/^0\d{9}$/.test(dto.phone) || !dto.driverId || !dto.items.length)
      throw invalid('Kiểm tra tên, số điện thoại, sản phẩm và tài xế.');
    const verify = async (tx: Tx) => {
      const { rate, store } = await this.setup(storeId, tx);
      if (!rate || !store.address) throw changed();
      return this.maps.verify(rate, store.address, dto.address, dto.proof);
    };
    const fee = await verify(this.db);
    return this.commands.create(
      user,
      { items: dto.items, payments: [], expectedTotal: dto.expectedTotal, note: dto.note },
      'ship:' + dto.id,
      client,
      {
        fee,
        method: dto.payment,
        attach: async (tx, orderId) => {
          await verify(tx);
          await this.save(tx, storeId, dto, { orderId, fee, meters: dto.proof.meters });
        },
      },
    );
  }
  async transition(user: AuthUser, id: string, { status }: TransitionDto, client: ClientInfo) {
    const { storeId } = user;
    const row = await this.db.delivery.findFirst({ where: { storeId, id } });
    if (!row) throw changed();
    if (status === 'cancelled' && row.orderId)
      return this.commands.cancel(
        user,
        row.orderId,
        'Hủy giao hàng nội bộ',
        'cancel:' + id,
        client,
        true,
      );
    if (status === 'completed' && row.orderId)
      return this.commands.completeDelivery(user, row.orderId, 'paid:' + id, client);
    const from = status === 'delivering' ? 'assigned' : 'draft';
    if (status === 'completed' || row.status !== from) throw changed();
    const result = await this.db.delivery.updateMany({
      where: { storeId, id, status: from, version: row.version },
      data: { status, version: { increment: 1 } },
    });
    if (!result.count) throw changed();
    return { id };
  }
}
