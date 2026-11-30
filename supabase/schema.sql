create table if not exists public.sessions (
  id           text primary key,
  join_code    text not null unique,
  screen_token text not null unique,
  version      integer not null default 1,
  state        jsonb not null,
  updated_at   timestamptz not null default now()
);

create table if not exists public.player_tokens (
  token      text primary key,
  session_id text not null references public.sessions(id) on delete cascade,
  player_id  text not null
);
create index if not exists player_tokens_session_id_idx on public.player_tokens (session_id);

create table if not exists public.question_sets (
  id         text primary key,
  name       text not null,
  questions  jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.sessions      enable row level security;
alter table public.player_tokens enable row level security;
alter table public.question_sets enable row level security;
-- No policies: anon/authenticated roles get nothing. The server uses the service role key.

-- Cheap polling and presence (additive; safe to re-run).
-- sessions.rev / wake_at / summary are rewritten on every state write so polls,
-- the sessions list and the checklist never read the state jsonb.
alter table public.sessions add column if not exists rev            integer;
alter table public.sessions add column if not exists wake_at        bigint;
alter table public.sessions add column if not exists summary        jsonb;
alter table public.sessions add column if not exists screen_seen_at bigint;

-- Presence lives on the token row (one tiny update at most every 15 s per phone).
alter table public.player_tokens add column if not exists device_id    text;
alter table public.player_tokens add column if not exists last_seen_at bigint;

-- Token rows converge under concurrent syncs (additive; safe to re-run).
-- Each row remembers the state version it was synced from. A sync only overwrites
-- rows from the same or an older version, and only deletes rows from older
-- versions, so a slow, stale sync can neither drop a newly added token nor write
-- back an older device_id.
alter table public.player_tokens add column if not exists state_version integer not null default 0;

create or replace function public.sync_player_tokens(p_session_id text, p_version integer, p_rows jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.player_tokens as t (token, session_id, player_id, device_id, state_version)
  select r->>'token', p_session_id, r->>'player_id', r->>'device_id', p_version
  from jsonb_array_elements(p_rows) as r
  on conflict (token) do update
    set session_id    = excluded.session_id,
        player_id     = excluded.player_id,
        device_id     = excluded.device_id,
        state_version = excluded.state_version
    where t.state_version <= excluded.state_version;

  delete from public.player_tokens t
  where t.session_id = p_session_id
    and t.state_version < p_version
    and not exists (select 1 from jsonb_array_elements(p_rows) as r where r->>'token' = t.token);
end;
$$;

revoke all on function public.sync_player_tokens(text, integer, jsonb) from public, anon, authenticated;
grant execute on function public.sync_player_tokens(text, integer, jsonb) to service_role;
