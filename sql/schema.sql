create table if not exists flowda_watch_events (
  event_id text primary key,
  event_name text not null,
  job_id text,
  check_id text,
  product_url text,
  detected_at timestamptz,
  changed boolean,
  price_available boolean,
  before_price numeric,
  after_price numeric,
  currency text,
  change_amount numeric,
  change_percent numeric,
  drop_amount numeric,
  drop_percent numeric,
  price_direction text,
  price_alert boolean,
  alert_reason text,
  min_drop_percent numeric,
  min_drop_amount numeric,
  received_at timestamptz not null default now(),
  payload jsonb not null
);

create index if not exists flowda_watch_events_job_id_idx
  on flowda_watch_events (job_id);

create index if not exists flowda_watch_events_detected_at_idx
  on flowda_watch_events (detected_at desc);
