CREATE OR REPLACE FUNCTION public.finished_prode_statistics(target_game_id uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with game as (
    select g.id, g.name, g.game_type, g.winners_published_at
    from public.prode_games g
    where g.id = target_game_id and g.status = 'finished'
      and g.winners_published_at is not null and g.winners_published_at <= now()
      and auth.uid() is not null
  ), fixtures as (
    select m.id, m.kickoff_at, h.name as home, a.name as away,
      m.home_score, m.away_score, m.result::text as result
    from game g
    join public.matches m on (
      g.game_type = 'express' and exists (
        select 1 from public.express_game_matches em where em.prode_game_id = g.id and em.match_id = m.id
      )
    ) or (
      g.game_type = 'automatic' and exists (
        select 1 from public.prode_game_matchdays gm where gm.prode_game_id = g.id and gm.matchday_id = m.matchday_id
      )
    )
    join public.teams h on h.id = m.home_team_id
    join public.teams a on a.id = m.away_team_id
  ), entries as (
    select p.id, p.entry_number, p.hits,
      coalesce(nullif(prof.username, ''), o.username, 'Jugador') as username,
      coalesce(o.is_automatic, false) as automatic,
      exists (select 1 from public.winners w where w.prode_game_id = p.prode_game_id
        and w.participation_id = p.id) as winner
    from game g
    join public.participations p on p.prode_game_id = g.id and p.status = 'confirmed'
    left join public.profiles prof on prof.id = p.user_id
    left join public.offline_players o on o.id = p.offline_player_id
    where exists (select 1 from public.payments pay where pay.participation_id = p.id and pay.status = 'approved')
  )
  select jsonb_build_object(
    'name', g.name,
    'published_at', g.winners_published_at,
    'matches', coalesce((select jsonb_agg(
      jsonb_build_object('id', f.id, 'home', f.home, 'away', f.away,
        'home_score', f.home_score, 'away_score', f.away_score, 'result', f.result)
      order by f.kickoff_at, f.id) from fixtures f), '[]'::jsonb),
    'entries', coalesce((select jsonb_agg(
      jsonb_build_object('username', e.username, 'entry_number', e.entry_number,
        'hits', e.hits, 'automatic', false, 'winner', e.winner,
        'picks', coalesce((select jsonb_object_agg(k.match_id::text, k.prediction::text || coalesce(k.secondary_prediction, ''))
          from public.predictions k join fixtures f on f.id = k.match_id
          where k.participation_id = e.id), '{}'::jsonb))
      order by e.hits desc, lower(e.username), e.entry_number, e.id) from entries e), '[]'::jsonb)
  )
  from game g;
$function$;
