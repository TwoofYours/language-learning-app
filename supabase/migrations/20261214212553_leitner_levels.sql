-- Stufensystem 0-5 und atomare Bewertung (ersetzt die Fassung aus initial_schema)
alter table public.sentence_progress
  add column level int not null default 0 check (level between 0 and 5);

create or replace function public.rate_sentence(
  p_event_id text, p_sentence_id uuid, p_rating text, p_requeue boolean, p_scope_ids uuid[], p_session jsonb
) returns int
language plpgsql security invoker set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_native text; v_foreign text;
  v_step int;
begin
  if v_uid is null then raise exception 'nicht angemeldet'; end if;
  if p_rating not in ('schwer','mittel','leicht') then raise exception 'ungültige Bewertung'; end if;

  select native_lang, foreign_lang into v_native, v_foreign from public.sentences where id = p_sentence_id;
  if v_native is null then raise exception 'Satz nicht gefunden'; end if;

  -- doppelt gesendete Bewertung (z. B. offline nachgereicht) nur einmal zählen
  insert into public.processed_events(user_id, event_id) values (v_uid, p_event_id) on conflict do nothing;
  if not found then
    select step_counter into v_step from public.learn_profiles
      where user_id = v_uid and native_lang = v_native and foreign_lang = v_foreign;
    return coalesce(v_step, 0);
  end if;

  insert into public.learn_profiles(user_id, native_lang, foreign_lang, step_counter, session)
    values (v_uid, v_native, v_foreign, 1, p_session)
  on conflict (user_id, native_lang, foreign_lang)
    do update set step_counter = public.learn_profiles.step_counter + 1,
                  session = coalesce(p_session, public.learn_profiles.session), updated_at = now()
  returning step_counter into v_step;

  -- Stufen 0-5: Schwer -> 0, Mittel -> bleibt, Leicht -> +1
  insert into public.sentence_progress as sp
    (user_id, sentence_id, difficulty, level, repetitions, count_hard, count_medium, count_easy, easy_streak, last_seen_step, last_trained_at)
  values (v_uid, p_sentence_id, p_rating, case when p_rating = 'leicht' then 1 else 0 end, 1,
          (p_rating='schwer')::int, (p_rating='mittel')::int, (p_rating='leicht')::int, (p_rating='leicht')::int, v_step, now())
  on conflict (user_id, sentence_id) do update set
    difficulty = p_rating,
    level = case p_rating when 'schwer' then 0 when 'leicht' then least(sp.level + 1, 5) else sp.level end,
    repetitions = sp.repetitions + 1,
    count_hard = sp.count_hard + (p_rating='schwer')::int,
    count_medium = sp.count_medium + (p_rating='mittel')::int,
    count_easy = sp.count_easy + (p_rating='leicht')::int,
    easy_streak = case when p_rating='leicht' then sp.easy_streak + 1 else 0 end,
    last_seen_step = v_step, last_trained_at = now();

  -- andere Vormerkungen im aktuellen Bereich rücken eine Karte vor (außerhalb pausieren sie)
  update public.requeue set cards_remaining = greatest(cards_remaining - 1, 0)
    where user_id = v_uid and native_lang = v_native and foreign_lang = v_foreign
      and sentence_id <> p_sentence_id and sentence_id = any(coalesce(p_scope_ids, '{}'));

  delete from public.requeue
    where user_id = v_uid and native_lang = v_native and foreign_lang = v_foreign and sentence_id = p_sentence_id;
  if p_requeue then
    insert into public.requeue(user_id, native_lang, foreign_lang, sentence_id, rating, cards_remaining)
    values (v_uid, v_native, v_foreign, p_sentence_id, p_rating, case p_rating when 'schwer' then 5 when 'mittel' then 7 else 10 end);
  end if;
  return v_step;
end $$;
