import { Prisma } from '@prisma/client';

export function schemaName(id: string) {
  if (!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(id))
    throw new Error('Invalid company UUID');
  return 'tenant_' + id.replace(/-/g, '');
}

export async function provision(tx: Prisma.TransactionClient, id: string) {
  const schema = schemaName(id);
  // Only the validated UUID is interpolated. Copy definitions, never rows.
  await tx.$executeRawUnsafe(`DO $tenant$
    DECLARE r record;
    BEGIN
      CREATE SCHEMA ${schema};
      FOR r IN SELECT typname FROM pg_type WHERE typnamespace='public'::regnamespace AND typtype='e'
        AND typname IN ('Role','StoreStatus','UserStatus') LOOP
        EXECUTE format('CREATE DOMAIN ${schema}.%I AS public.%I', r.typname, r.typname);
      END LOOP;
      CREATE VIEW ${schema}.stores AS SELECT * FROM public.stores WHERE company_id='${id}'::uuid WITH CHECK OPTION;
      CREATE VIEW ${schema}.users AS SELECT * FROM public.users WHERE store_id IN (SELECT id FROM ${schema}.stores) WITH CHECK OPTION;
      FOR r IN SELECT tablename FROM pg_tables WHERE schemaname='public'
        AND tablename NOT IN ('_prisma_migrations','companies','service_plans','stores','users','sessions','password_reset_otps','sepay_intents','sepay_events') LOOP
        EXECUTE format('CREATE TABLE ${schema}.%I (LIKE public.%I INCLUDING ALL)', r.tablename,r.tablename);
      END LOOP;
      PERFORM public.bind_company_enums('${id}'::uuid);
      FOR r IN SELECT t.relname,c.conname,pg_get_constraintdef(c.oid) AS def
        FROM pg_constraint c JOIN pg_class t ON t.oid=c.conrelid
        WHERE c.contype='f' AND t.relnamespace='public'::regnamespace
        AND to_regclass(format('${schema}.%I',t.relname)) IS NOT NULL AND t.relname NOT IN ('stores','users') LOOP
        EXECUTE format('ALTER TABLE ${schema}.%I ADD CONSTRAINT %I %s',r.relname,r.conname,
          regexp_replace(r.def, 'REFERENCES (public[.])?', 'REFERENCES ' ||
          CASE WHEN r.def ~ 'REFERENCES (public[.])?(users|stores|sessions)[(]' THEN 'public.' ELSE '${schema}.' END));
      END LOOP;
    END $tenant$`);
}
