create table if not exists flowda_watch_events (
  event_id text primary key,
  event_name text not null,
  job_id text,
  check_id text,
  product_url text,
  detected_at timestamptz,
  received_at timestamptz not null default now(),
  payload jsonb not null
);

create index if not exists flowda_watch_events_job_id_idx
  on flowda_watch_events (job_id);

create index if not exists flowda_watch_events_detected_at_idx
  on flowda_watch_events (detected_at desc);
