-- Stop deployment if a tenant is missing a table or column from the public template.
DO $check$
DECLARE missing text;
BEGIN
  SELECT format('%I.%I.%I', 'tenant_' || replace(c.id::text, '-', ''), a.relname, a.attname)
  INTO missing
  FROM public.companies c
  CROSS JOIN (
    SELECT t.relname, col.attname
    FROM pg_class t JOIN pg_attribute col ON col.attrelid=t.oid
    WHERE t.relnamespace='public'::regnamespace AND t.relkind='r'
      AND t.relname NOT IN ('_prisma_migrations','companies','service_plans','stores','users','sessions','password_reset_otps','sepay_intents','sepay_events')
      AND col.attnum>0 AND NOT col.attisdropped
  ) a
  WHERE NOT EXISTS (
    SELECT 1 FROM pg_attribute target
    WHERE target.attrelid=to_regclass(format('%I.%I', 'tenant_' || replace(c.id::text, '-', ''), a.relname))
      AND target.attname=a.attname AND target.attnum>0 AND NOT target.attisdropped
  ) LIMIT 1;
  IF missing IS NOT NULL THEN
    RAISE EXCEPTION 'Missing tenant column %. Apply the tenant migration before starting the API.', missing;
  END IF;
END $check$;
