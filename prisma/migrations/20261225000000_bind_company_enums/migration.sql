-- LIKE copies enum columns by OID. Prisma casts parameters to the tenant's
-- schema-qualified type. Domains over enums cannot resolve polymorphic enum_eq.
CREATE FUNCTION public.bind_company_enums(company_uuid uuid) RETURNS void
LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
DECLARE
  ns text := 'tenant_' || replace(company_uuid::text, '-', '');
  typ record;
  col record;
  default_label text;
BEGIN
  FOR typ IN
    SELECT DISTINCT t.oid, t.typname
    FROM pg_attribute a
    JOIN pg_class c ON c.oid = a.attrelid
    JOIN pg_type t ON t.oid = a.atttypid
    WHERE c.relnamespace = to_regnamespace(ns) AND c.relkind = 'r'
      AND t.typnamespace = 'public'::regnamespace AND t.typtype = 'e'
      AND a.attnum > 0 AND NOT a.attisdropped
  LOOP
    IF EXISTS (SELECT 1 FROM pg_type WHERE typnamespace = to_regnamespace(ns)
               AND typname = typ.typname AND typtype = 'd') THEN
      EXECUTE format('DROP DOMAIN %I.%I', ns, typ.typname);
    END IF;

    EXECUTE format('CREATE TYPE %I.%I AS ENUM (%s)', ns, typ.typname,
      (SELECT string_agg(quote_literal(enumlabel), ', ' ORDER BY enumsortorder)
       FROM pg_enum WHERE enumtypid = typ.oid));

    FOR col IN
      SELECT c.relname, a.attname, pg_get_expr(d.adbin,d.adrelid) AS default_expr
      FROM pg_attribute a
      JOIN pg_class c ON c.oid = a.attrelid
      LEFT JOIN pg_attrdef d ON d.adrelid = c.oid AND d.adnum = a.attnum
      WHERE c.relnamespace = to_regnamespace(ns) AND c.relkind = 'r'
        AND a.atttypid = typ.oid AND a.attnum > 0 AND NOT a.attisdropped
    LOOP
      IF col.default_expr IS NOT NULL THEN
        EXECUTE format('SELECT (%s)::text', col.default_expr) INTO default_label;
        EXECUTE format('ALTER TABLE %I.%I ALTER COLUMN %I DROP DEFAULT', ns, col.relname, col.attname);
      END IF;
      EXECUTE format('ALTER TABLE %I.%I ALTER COLUMN %I TYPE %I.%I USING %I::text::%I.%I',
        ns, col.relname, col.attname, ns, typ.typname, col.attname, ns, typ.typname);
      IF col.default_expr IS NOT NULL THEN
        EXECUTE format('ALTER TABLE %I.%I ALTER COLUMN %I SET DEFAULT %L', ns, col.relname, col.attname, default_label);
      END IF;
    END LOOP;
  END LOOP;
END;
$$;

DO $$
DECLARE company_uuid uuid;
BEGIN
  FOR company_uuid IN SELECT id FROM public.companies LOOP
    PERFORM public.bind_company_enums(company_uuid);
  END LOOP;
END;
$$;
