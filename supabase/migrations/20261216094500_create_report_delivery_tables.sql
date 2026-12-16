-- Laporan 4D: konfigurasi pengirim, penerima, riwayat run, dan status per penerima.
-- Semua akses aplikasi dilakukan melalui Edge Functions yang memvalidasi Master Admin.
-- Tidak memberi akses langsung kepada anon/authenticated.

create table if not exists public.yg_report_settings (
  singleton_id smallint primary key default 1 check (singleton_id = 1),
  sender_email text not null default 'roni97676@gmail.com',
  sender_authorized boolean not null default false,
  provider text not null default 'google_apps_script'
    check (provider in ('google_apps_script', 'cloudflare_email')),
  authorized_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.app_users(id) on delete set null,
  constraint yg_report_settings_sender_email_check
    check (sender_email = lower(btrim(sender_email)) and position('@' in sender_email) > 1)
);

insert into public.yg_report_settings (singleton_id, sender_email, sender_authorized, provider)
values (1, 'roni97676@gmail.com', false, 'google_apps_script')
on conflict (singleton_id) do nothing;

create table if not exists public.yg_report_recipients (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  is_active boolean not null default true,
  created_by uuid references public.app_users(id) on delete set null,
  updated_by uuid references public.app_users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint yg_report_recipients_email_check
    check (email = lower(btrim(email)) and position('@' in email) > 1)
);

create unique index if not exists yg_report_recipients_email_lower_uidx
  on public.yg_report_recipients (lower(email));

create table if not exists public.yg_report_runs (
  id uuid primary key default gen_random_uuid(),
  idempotency_key text not null unique,
  initiated_by uuid not null references public.app_users(id) on delete restrict,
  report_type text not null check (report_type in ('abs', 'nilai', 'gab')),
  filter_snapshot jsonb not null default '{}'::jsonb,
  summary_snapshot jsonb not null default '{}'::jsonb,
  sender_email text not null,
  status text not null default 'pending'
    check (status in ('pending', 'blocked', 'sending', 'sent', 'partial', 'failed', 'cancelled')),
  pdf_storage_path text,
  created_at timestamptz not null default now(),
  started_at timestamptz,
  finished_at timestamptz,
  updated_at timestamptz not null default now()
);

create index if not exists yg_report_runs_created_at_idx
  on public.yg_report_runs (created_at desc);
create index if not exists yg_report_runs_initiated_by_created_at_idx
  on public.yg_report_runs (initiated_by, created_at desc);
create index if not exists yg_report_runs_status_created_at_idx
  on public.yg_report_runs (status, created_at desc);

create table if not exists public.yg_report_deliveries (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references public.yg_report_runs(id) on delete cascade,
  recipient_email text not null,
  status text not null default 'pending'
    check (status in ('pending', 'sent', 'failed', 'skipped')),
  attempt_count integer not null default 0 check (attempt_count >= 0),
  provider text,
  provider_message_id text,
  error_code text,
  error_message text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  last_attempt_at timestamptz,
  delivered_at timestamptz
);

create unique index if not exists yg_report_deliveries_run_recipient_uidx
  on public.yg_report_deliveries (run_id, lower(recipient_email));
create index if not exists yg_report_deliveries_run_status_idx
  on public.yg_report_deliveries (run_id, status);
create index if not exists yg_report_deliveries_status_updated_idx
  on public.yg_report_deliveries (status, updated_at desc);

alter table public.yg_report_settings enable row level security;
alter table public.yg_report_recipients enable row level security;
alter table public.yg_report_runs enable row level security;
alter table public.yg_report_deliveries enable row level security;

revoke all on table public.yg_report_settings from public, anon, authenticated;
revoke all on table public.yg_report_recipients from public, anon, authenticated;
revoke all on table public.yg_report_runs from public, anon, authenticated;
revoke all on table public.yg_report_deliveries from public, anon, authenticated;

grant select, insert, update, delete on table public.yg_report_settings to service_role;
grant select, insert, update, delete on table public.yg_report_recipients to service_role;
grant select, insert, update, delete on table public.yg_report_runs to service_role;
grant select, insert, update, delete on table public.yg_report_deliveries to service_role;
