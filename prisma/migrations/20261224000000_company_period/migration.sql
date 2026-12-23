BEGIN;
ALTER TABLE service_plans ADD COLUMN billing_cycle VARCHAR(10);
UPDATE service_plans SET billing_cycle = CASE
 WHEN price=0 OR (price IS NULL AND name='Dùng thử') THEN 'free'
 WHEN end_date + 1 = (start_date + interval '1 year')::date THEN 'yearly'
 WHEN end_date + 1 = (start_date + interval '1 month')::date THEN 'monthly'
 ELSE NULL END;
UPDATE service_plans SET price=0 WHERE billing_cycle='free';
ALTER TABLE service_plans ADD CONSTRAINT valid_cycle CHECK (billing_cycle IN ('free','monthly','yearly'));
ALTER TABLE service_plans RENAME COLUMN start_date TO legacy_start_date;
ALTER TABLE service_plans RENAME COLUMN end_date TO legacy_end_date;
ALTER TABLE companies ADD COLUMN start_date DATE;
UPDATE companies c SET start_date=p.legacy_start_date FROM service_plans p
WHERE c.plan=p.name AND p.legacy_start_date<=LEAST(c.expires,(now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date);
ALTER TABLE companies ADD CONSTRAINT company_period CHECK (start_date<=expires);
COMMIT;
