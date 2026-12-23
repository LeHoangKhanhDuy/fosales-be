import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { tenant } from './tenant.interceptor';
import { schemaName } from './tenant-schema';

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  private readonly clients = new Map<string, { db: PrismaClient; lastUsed: number }>();
  private readonly cleanup = setInterval(() => {
    for (const [id, entry] of this.clients) {
      if (Date.now() - entry.lastUsed < 300_000) continue;
      this.clients.delete(id);
      void entry.db.$disconnect();
    }
  }, 60_000).unref();

  constructor() {
    super();
    return new Proxy(this, {
      get(target, key) {
        const id = tenant.getStore();
        const db = id ? target.forCompany(id) : target;
        const value = Reflect.get(db, key);
        return typeof value === 'function' ? value.bind(db) : value;
      },
    });
  }

  private forCompany(id: string) {
    const cached = this.clients.get(id);
    if (cached) {
      cached.lastUsed = Date.now();
      return cached.db;
    }
    const url = new URL(process.env.DATABASE_URL!);
    url.searchParams.set('schema', schemaName(id));
    url.searchParams.set('connection_limit', '2');
    const client = new PrismaClient({ datasourceUrl: url.toString() });
    this.clients.set(id, { db: client, lastUsed: Date.now() });
    return client;
  }

  async onModuleInit() {
    await this.$connect();
  }

  async onModuleDestroy() {
    clearInterval(this.cleanup);
    await Promise.all([
      this.$disconnect(),
      ...Array.from(this.clients.values(), (entry) => entry.db.$disconnect()),
    ]);
  }
}
