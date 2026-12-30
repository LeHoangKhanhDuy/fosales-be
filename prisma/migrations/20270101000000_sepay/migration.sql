CREATE TABLE public.sepay_intents (
  code text PRIMARY KEY,
  payment_id uuid NOT NULL UNIQUE,
  order_id uuid NOT NULL UNIQUE,
  store_id uuid NOT NULL,
  bin text NOT NULL,
  account text NOT NULL,
  amount integer NOT NULL,
  created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE public.sepay_events (
  event_id bigint PRIMARY KEY,
  store_id uuid NOT NULL,
  code text,
  amount bigint NOT NULL,
  reference text,
  status text NOT NULL,
  settled_payment uuid UNIQUE,
  created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX sepay_events_store_id_code_idx ON public.sepay_events(store_id,code);
