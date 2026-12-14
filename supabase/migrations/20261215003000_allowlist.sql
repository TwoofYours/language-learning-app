-- Nur freigeschaltete E-Mail-Adressen dürfen die App nutzen (KI, Audio, Spracherkennung, Daten speichern).
-- Neue Person freischalten:  insert into public.allowed_emails(email, note) values ('name@example.com', 'Kollege');
create table if not exists public.allowed_emails (email text primary key, note text, created_at timestamptz not null default now());
alter table public.allowed_emails enable row level security;
create or replace function public.is_allowed() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.allowed_emails where lower(email) = lower(coalesce(auth.jwt() ->> 'email', '')));
$$;
revoke all on function public.is_allowed() from public, anon;
grant execute on function public.is_allowed() to authenticated;
-- Alle Zeilenrechte zusätzlich mit "and (select public.is_allowed())" versehen (siehe Datenbank).
