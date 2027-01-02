ALTER TABLE public.service_plans
ADD COLUMN disabled_features TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
ADD COLUMN store_limit INTEGER CHECK (store_limit >= 0),
ADD COLUMN staff_limit INTEGER CHECK (staff_limit >= 0),
ADD COLUMN product_limit INTEGER CHECK (product_limit >= 0),
ADD COLUMN monthly_order_limit INTEGER CHECK (monthly_order_limit >= 0);
