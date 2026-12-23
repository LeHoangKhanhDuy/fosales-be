ALTER TABLE service_plans
  RENAME COLUMN days TO legacy_days;
ALTER TABLE service_plans
  ADD COLUMN start_date DATE,
  ADD COLUMN end_date DATE,
  ADD CONSTRAINT service_plan_dates CHECK (
    (start_date IS NULL AND end_date IS NULL) OR
    (start_date IS NOT NULL AND end_date IS NOT NULL AND end_date >= start_date)
  );
