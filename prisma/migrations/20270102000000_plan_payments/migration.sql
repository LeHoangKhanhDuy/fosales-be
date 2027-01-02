ALTER TABLE public.service_plans ADD COLUMN payment_methods TEXT[] NOT NULL DEFAULT ARRAY['cash','transfer','card','ewallet']::TEXT[];
