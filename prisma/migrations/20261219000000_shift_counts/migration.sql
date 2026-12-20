ALTER TABLE "work_shifts"
  ADD COLUMN "reserve_counts" JSONB,
  ADD COLUMN "reserve_confirmed_at" TIMESTAMP(3),
  ADD COLUMN "withdrawal_counts" JSONB;
