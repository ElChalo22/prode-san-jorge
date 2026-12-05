-- Admin removal of one participation, with a private audit snapshot and a user email.
-- The email is queued as a custom transactional message with no participation FK,
-- so deleting the entry cannot cascade away its own explanation email.

create table public.admin_removed_participations (
  id uuid primary key default gen_random_uuid(),
  participation_id uuid not null,
  prode_game_id uuid not null,
  user_id uuid not null,
  admin_id uuid not null,
  reason text not null check (char_length(btrim(reason)) between 5 and 1000),
  snapshot jsonb not null,
  recipient_email text,
  email_enqueued boolean not null default false,
  deleted_at timestamptz not null default now()
);

alter table public.admin_removed_participations enable row level security;
revoke all privileges on table public.admin_removed_participations from public, anon, authenticated;

create or replace function public.admin_play_removal_games()
returns table (game_id uuid, game_name text, game_status text, play_count bigint)
language plpgsql
stable
security definer
set search_path = ''
as $function$
begin
  if (select public.is_staff()) is not true then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;

  return query
    select g.id, g.name, g.status::text, count(p.id)::bigint
    from public.prode_games g
    join public.participations p on p.prode_game_id = g.id
    where p.user_id is not null
    group by g.id, g.name, g.status, g.created_at
    order by g.created_at desc, g.name;
end;
$function$;

create or replace function public.admin_play_removal_users(target_game_id uuid)
returns table (user_id uuid, username text, full_name text, play_count bigint)
language plpgsql
stable
security definer
set search_path = ''
as $function$
begin
  if (select public.is_staff()) is not true then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;

  return query
    select p.user_id,
      coalesce(nullif(profile.username, ''), nullif(profile.full_name, ''), 'Usuario')::text,
      profile.full_name,
      count(p.id)::bigint
    from public.participations p
    join public.profiles profile on profile.id = p.user_id
    where p.prode_game_id = target_game_id
      and p.user_id is not null
    group by p.user_id, profile.username, profile.full_name
    order by coalesce(nullif(profile.username, ''), nullif(profile.full_name, ''), 'Usuario');
end;
$function$;

create or replace function public.admin_play_removal_plays(target_game_id uuid, target_user_id uuid)
returns table (
  play_id uuid,
  entry_number integer,
  status text,
  created_at timestamptz,
  submitted_at timestamptz,
  confirmed_at timestamptz,
  hits integer,
  predictions jsonb
)
language plpgsql
stable
security definer
set search_path = ''
as $function$
begin
  if (select public.is_staff()) is not true then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;

  return query
    select p.id, p.entry_number, p.status::text, p.created_at, p.submitted_at, p.confirmed_at, p.hits,
      coalesce((
        select jsonb_agg(jsonb_build_object(
          'match_id', prediction.match_id,
          'home_team', home_team.name,
          'away_team', away_team.name,
          'kickoff_at', match.kickoff_at,
          'prediction', prediction.prediction::text,
          'secondary_prediction', prediction.secondary_prediction,
          'is_double_chance', prediction.is_double_chance
        ) order by match.kickoff_at, match.id)
        from public.predictions prediction
        join public.matches match on match.id = prediction.match_id
        join public.teams home_team on home_team.id = match.home_team_id
        join public.teams away_team on away_team.id = match.away_team_id
        where prediction.participation_id = p.id
      ), '[]'::jsonb)
    from public.participations p
    where p.prode_game_id = target_game_id
      and p.user_id = target_user_id
    order by p.entry_number desc, p.created_at desc;
end;
$function$;

create or replace function public.admin_remove_participation_with_reason(
  target_game_id uuid,
  target_user_id uuid,
  target_participation_id uuid,
  reason text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_admin_id uuid := auth.uid();
  v_play public.participations%rowtype;
  v_game_name text;
  v_username text;
  v_email text;
  v_email_verified boolean := false;
  v_email_queued boolean := false;
  v_email_enabled boolean := false;
  v_email_id uuid;
  v_audit_id uuid := gen_random_uuid();
  v_reason text := btrim(reason);
  v_snapshot jsonb;
  v_subject text;
  v_body text;
begin
  if v_admin_id is null or (select public.is_staff()) is not true then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if v_reason is null or char_length(v_reason) not between 5 and 1000 then
    raise exception 'Escribí un motivo de entre 5 y 1000 caracteres';
  end if;

  select p.* into v_play
  from public.participations p
  where p.id = target_participation_id
    and p.prode_game_id = target_game_id
    and p.user_id = target_user_id
  for update;
  if not found then
    raise exception 'La jugada ya no está disponible' using errcode = 'P0002';
  end if;

  select g.name into v_game_name
  from public.prode_games g
  where g.id = v_play.prode_game_id;
  select coalesce(nullif(profile.username, ''), nullif(profile.full_name, ''),
    nullif(btrim(concat_ws(' ', profile.first_name, profile.last_name)), ''), 'Jugador')
    into v_username
  from public.profiles profile
  where profile.id = target_user_id;
  select lower(btrim(user_auth.email)), user_auth.email_confirmed_at is not null
    into v_email, v_email_verified
  from auth.users user_auth
  where user_auth.id = target_user_id;
  v_email_enabled := coalesce((
    select settings.enabled from public.email_automation_settings settings where settings.id = true
  ), false);

  v_snapshot := jsonb_build_object(
    'participation', to_jsonb(v_play),
    'predictions', coalesce((
      select jsonb_agg(to_jsonb(prediction) order by prediction.match_id)
      from public.predictions prediction where prediction.participation_id = v_play.id
    ), '[]'::jsonb),
    'payments', coalesce((
      select jsonb_agg(to_jsonb(payment) order by payment.id)
      from public.payments payment where payment.participation_id = v_play.id
    ), '[]'::jsonb),
    'payment_receipts', coalesce((
      select jsonb_agg(to_jsonb(receipt) order by receipt.id)
      from public.payment_receipts receipt
      join public.payments payment on payment.id = receipt.payment_id
      where payment.participation_id = v_play.id
    ), '[]'::jsonb),
    'winners', coalesce((
      select jsonb_agg(to_jsonb(winner) order by winner.id)
      from public.winners winner where winner.participation_id = v_play.id
    ), '[]'::jsonb),
    'email_outbox', coalesce((
      select jsonb_agg(to_jsonb(mail) order by mail.id)
      from public.email_outbox mail where mail.participation_id = v_play.id
    ), '[]'::jsonb),
    'referrals', coalesce((
      select jsonb_agg(to_jsonb(referral) order by referral.id)
      from public.player_referrals referral where referral.qualified_participation_id = v_play.id
    ), '[]'::jsonb)
  );

  if v_email is not null and v_email_verified then
    v_subject := 'Aviso sobre tu jugada en ' || coalesce(v_game_name, 'el prode');
    v_body := format(
      E'Hola, @%s.\n\nLa administración eliminó tu jugada %s de "%s".\n\nMotivo informado por administración:\n%s\n\nSi creés que se trata de un error, respondé este correo para comunicarte con el equipo.',
      coalesce(v_username, 'jugador'), v_play.entry_number, coalesce(v_game_name, 'el prode'), v_reason
    );
    insert into public.email_outbox (event_key, user_id, kind, game_id, participation_id, recipient_email, payload)
    values (
      'play_removed:' || v_audit_id::text,
      target_user_id,
      'custom',
      null,
      null,
      v_email,
      jsonb_build_object('username', coalesce(v_username, 'Jugador'), 'subject', v_subject, 'body', v_body)
    )
    on conflict (event_key) do nothing
    returning id into v_email_id;
    v_email_queued := v_email_id is not null;
  end if;

  insert into public.admin_removed_participations (
    id, participation_id, prode_game_id, user_id, admin_id, reason, snapshot,
    recipient_email, email_enqueued
  )
  values (
    v_audit_id, v_play.id, v_play.prode_game_id, target_user_id, v_admin_id, v_reason,
    v_snapshot, case when v_email_verified then v_email else null end, v_email_queued
  );

  delete from public.participations p where p.id = v_play.id;

  return jsonb_build_object(
    'deleted', true,
    'email_queued', v_email_queued,
    'email_automation_enabled', v_email_enabled
  );
end;
$function$;

revoke all privileges on function public.admin_play_removal_games() from public, anon;
revoke all privileges on function public.admin_play_removal_users(uuid) from public, anon;
revoke all privileges on function public.admin_play_removal_plays(uuid, uuid) from public, anon;
revoke all privileges on function public.admin_remove_participation_with_reason(uuid, uuid, uuid, text) from public, anon;

grant execute on function public.admin_play_removal_games() to authenticated;
grant execute on function public.admin_play_removal_users(uuid) to authenticated;
grant execute on function public.admin_play_removal_plays(uuid, uuid) to authenticated;
grant execute on function public.admin_remove_participation_with_reason(uuid, uuid, uuid, text) to authenticated;
