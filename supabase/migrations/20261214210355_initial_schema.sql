-- Sätze (Inhalt, gehört einem Nutzer)
create table public.sentences (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  native_text text not null,
  foreign_text text,
  native_lang text not null,
  foreign_lang text not null,
  explanation text,
  category text,
  subcategory text,
  sentence_type text,
  learn_direction text not null default 'native_to_foreign'
    check (learn_direction in ('native_to_foreign','foreign_to_native','both')),
  source text not null default 'eigen' check (source in ('eigen','ki_thema','ki_gespraech','import')),
  ai_generated boolean not null default false,
  status text not null default 'pruefen' check (status in ('pruefen','lernbereit','gelernt')),
  note text,
  audio_path text,
  audio_status text not null default 'fehlt'
    check (audio_status in ('fehlt','zu_erstellen','in_arbeit','vorhanden','fehler')),
  audio_error text,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index sentences_owner_lang_idx on public.sentences (owner_id, native_lang, foreign_lang) where archived_at is null;

-- Lernstand je Nutzer und Satz
create table public.sentence_progress (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  sentence_id uuid not null references public.sentences(id) on delete cascade,
  difficulty text check (difficulty in ('schwer','mittel','leicht')),
  repetitions int not null default 0,
  count_hard int not null default 0,
  count_medium int not null default 0,
  count_easy int not null default 0,
  easy_streak int not null default 0,
  last_seen_step int,
  last_trained_at timestamptz,
  primary key (user_id, sentence_id)
);

-- Sammlungen und Gespräche
create table public.collections (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null,
  kind text not null default 'sammlung' check (kind in ('sammlung','gespraech')),
  native_lang text not null,
  foreign_lang text not null,
  description text,
  archived_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.collection_items (
  id uuid primary key default gen_random_uuid(),
  collection_id uuid not null references public.collections(id) on delete cascade,
  sentence_id uuid not null references public.sentences(id) on delete cascade,
  position int,
  speaker text,
  created_at timestamptz not null default now(),
  unique (collection_id, sentence_id)
);
create index collection_items_sentence_idx on public.collection_items (sentence_id);

-- Lernprofil je Nutzer und Sprachpaar
create table public.learn_profiles (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  native_lang text not null,
  foreign_lang text not null,
  step_counter int not null default 0,
  selection jsonb,
  session jsonb,
  updated_at timestamptz not null default now(),
  primary key (user_id, native_lang, foreign_lang)
);

-- „Nochmal zeigen“-Vormerkungen
create table public.requeue (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  native_lang text not null,
  foreign_lang text not null,
  sentence_id uuid not null references public.sentences(id) on delete cascade,
  rating text not null check (rating in ('schwer','mittel','leicht')),
  cards_remaining int not null check (cards_remaining >= 0),
  queued_at timestamptz not null default now(),
  primary key (user_id, native_lang, foreign_lang, sentence_id)
);

-- Schutz vor doppelter Verarbeitung
create table public.processed_events (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  event_id text not null,
  created_at timestamptz not null default now(),
  primary key (user_id, event_id)
);

create or replace function public.touch_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin new.updated_at = now(); return new; end $$;
create trigger sentences_touch before update on public.sentences
  for each row execute function public.touch_updated_at();

alter table public.sentences enable row level security;
alter table public.sentence_progress enable row level security;
alter table public.collections enable row level security;
alter table public.collection_items enable row level security;
alter table public.learn_profiles enable row level security;
alter table public.requeue enable row level security;
alter table public.processed_events enable row level security;

create policy own_sentences on public.sentences for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy own_progress on public.sentence_progress for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy own_collections on public.collections for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy own_collection_items on public.collection_items for all to authenticated
  using (exists (select 1 from public.collections c where c.id = collection_id and c.owner_id = (select auth.uid())))
  with check (
    exists (select 1 from public.collections c where c.id = collection_id and c.owner_id = (select auth.uid()))
    and exists (select 1 from public.sentences s where s.id = sentence_id and s.owner_id = (select auth.uid())));
create policy own_profiles on public.learn_profiles for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy own_requeue on public.requeue for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy own_events on public.processed_events for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- Audio-Speicher (privat, je Nutzer ein Ordner)
insert into storage.buckets (id, name, public) values ('audio', 'audio', false)
  on conflict do nothing;
create policy audio_read_own on storage.objects for select to authenticated
  using (bucket_id = 'audio' and (storage.foldername(name))[1] = (select auth.uid())::text);
