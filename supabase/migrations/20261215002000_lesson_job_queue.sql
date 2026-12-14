-- Hintergrund-Warteschlange: Lektionen vorab schreiben lassen und Korrekturdurchgang (Lektorat) mit Opus.
-- Der geheime job_token wird beim Anlegen zufällig erzeugt und steht nur in der Datenbank (nicht im Repository).
create extension if not exists pg_net;
create extension if not exists pg_cron;

create table if not exists public.app_config (key text primary key, value text not null);
alter table public.app_config enable row level security;
insert into public.app_config(key, value) values
  ('job_token', replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '')),
  ('functions_url', 'https://<projekt-ref>.supabase.co/functions/v1'),
  ('anon_key', '<anon-key>')
on conflict (key) do nothing;

create table if not exists public.lesson_jobs (
  topic_id text not null, native_lang text not null, kind text not null check (kind in ('write','review')),
  attempts int not null default 0, last_try timestamptz, done boolean not null default false,
  primary key (topic_id, native_lang, kind)
);
alter table public.lesson_jobs enable row level security;

-- run_lesson_jobs(): siehe Datenbank (läuft jede Minute per pg_cron, höchstens 3 Aufträge pro Minute)
