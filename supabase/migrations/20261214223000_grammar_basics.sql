-- Bereich „Grundlagen“: zwischengespeicherte Lektionen, Lernstand je Übung, Schrittzähler je Sprache
create table public.grammar_lessons (
  topic_id text not null, native_lang text not null, content jsonb not null, model text,
  reviewed boolean not null default false, created_at timestamptz not null default now(),
  primary key (topic_id, native_lang)
);
alter table public.grammar_lessons enable row level security;
create policy read_lessons on public.grammar_lessons for select to authenticated using (true);

create table public.exercise_progress (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  lang text not null, exercise_id text not null,
  level int not null default 0 check (level between 0 and 5),
  repetitions int not null default 0, count_right int not null default 0, count_wrong int not null default 0,
  last_result text, last_seen_step int, last_trained_at timestamptz,
  primary key (user_id, exercise_id)
);
alter table public.exercise_progress enable row level security;
create policy own_exercise_progress on public.exercise_progress for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create table public.grammar_profiles (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  lang text not null, step_counter int not null default 0, updated_at timestamptz not null default now(),
  primary key (user_id, lang)
);
alter table public.grammar_profiles enable row level security;
create policy own_grammar_profiles on public.grammar_profiles for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- right -> Stufe +1, near -> bleibt, wrong -> Stufe 0
create or replace function public.rate_exercise(p_event_id text, p_lang text, p_exercise_id text, p_result text)
returns int language plpgsql security invoker set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_step int;
begin
  if v_uid is null then raise exception 'nicht angemeldet'; end if;
  if p_result not in ('right','near','wrong') then raise exception 'ungültiges Ergebnis'; end if;
  insert into public.processed_events(user_id, event_id) values (v_uid, p_event_id) on conflict do nothing;
  if not found then
    select step_counter into v_step from public.grammar_profiles where user_id = v_uid and lang = p_lang;
    return coalesce(v_step, 0);
  end if;
  insert into public.grammar_profiles(user_id, lang, step_counter) values (v_uid, p_lang, 1)
  on conflict (user_id, lang) do update set step_counter = public.grammar_profiles.step_counter + 1, updated_at = now()
  returning step_counter into v_step;
  insert into public.exercise_progress as ep (user_id, lang, exercise_id, level, repetitions, count_right, count_wrong, last_result, last_seen_step, last_trained_at)
  values (v_uid, p_lang, p_exercise_id, case when p_result = 'right' then 1 else 0 end, 1,
          (p_result = 'right')::int, (p_result = 'wrong')::int, p_result, v_step, now())
  on conflict (user_id, exercise_id) do update set
    level = case p_result when 'wrong' then 0 when 'right' then least(ep.level + 1, 5) else ep.level end,
    repetitions = ep.repetitions + 1, count_right = ep.count_right + (p_result = 'right')::int,
    count_wrong = ep.count_wrong + (p_result = 'wrong')::int,
    last_result = p_result, last_seen_step = v_step, last_trained_at = now();
  return v_step;
end $$;
