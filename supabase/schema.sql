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

-- Player inputs without whole-state compare-and-swap (additive; safe to re-run).
-- Answers, votes and picks go to one row per slot (player, kind, key); the server
-- folds them into the state later. inputs_rev tells pollers something arrived.
alter table public.sessions add column if not exists inputs_rev integer not null default 0;

create table if not exists public.player_inputs (
  session_id text    not null references public.sessions(id) on delete cascade,
  player_id  text    not null,
  kind       text    not null,
  key        text    not null,
  value      jsonb   not null,
  at         bigint  not null,
  seq        integer not null default 0,
  primary key (session_id, player_id, kind, key)
);
create index if not exists player_inputs_session_id_idx on public.player_inputs (session_id);
alter table public.player_inputs enable row level security;

-- Upsert rule: replace only with a higher seq, or an equal seq and a later at.
-- Always bumps inputs_rev; returns the new value (null if the session is gone).
create or replace function public.submit_player_input(
  p_session_id text, p_player_id text, p_kind text, p_key text, p_value jsonb, p_at bigint, p_seq integer
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v integer;
begin
  insert into public.player_inputs as i (session_id, player_id, kind, key, value, at, seq)
  values (p_session_id, p_player_id, p_kind, p_key, p_value, p_at, p_seq)
  on conflict (session_id, player_id, kind, key) do update
    set value = excluded.value, at = excluded.at, seq = excluded.seq
    where excluded.seq > i.seq or (excluded.seq = i.seq and excluded.at > i.at);

  update public.sessions set inputs_rev = coalesce(inputs_rev, 0) + 1
  where id = p_session_id
  returning inputs_rev into v;
  return v;
end;
$$;

-- Deletes folded inputs, only where slot, seq and at all still match (a newer tap survives).
create or replace function public.delete_player_inputs(p_session_id text, p_rows jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from public.player_inputs i
  using jsonb_array_elements(p_rows) as r
  where i.session_id = p_session_id
    and i.player_id = r->>'player_id'
    and i.kind = r->>'kind'
    and i.key = r->>'key'
    and i.seq = (r->>'seq')::integer
    and i.at = (r->>'at')::bigint;
end;
$$;

revoke all on function public.submit_player_input(text, text, text, text, jsonb, bigint, integer) from public, anon, authenticated;
revoke all on function public.delete_player_inputs(text, jsonb) from public, anon, authenticated;
grant execute on function public.submit_player_input(text, text, text, text, jsonb, bigint, integer) to service_role;
grant execute on function public.delete_player_inputs(text, jsonb) to service_role;

-- Commit-ordered input times (additive; safe to re-run).
-- Each input's stored `at` is max(its arrival time, the newest `at` stored for the
-- session + 1 ms), assigned under the session row lock in the same statement as the
-- insert and the inputs_rev bump. An input saved later therefore always folds after
-- every input saved before it, so it can never change the outcome of an input the
-- server has already confirmed. Rows stay append-only: the key is unique per input.
alter table public.sessions add column if not exists inputs_max_at bigint not null default 0;

create or replace function public.submit_player_input_ordered(
  p_session_id text, p_player_id text, p_kind text, p_slot_key text, p_suffix text, p_device text,
  p_value jsonb, p_at bigint, p_seq integer
)
returns table (inputs_rev integer, stored_at bigint)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_at  bigint;
  v_rev integer;
begin
  update public.sessions s
     set inputs_max_at = greatest(p_at, coalesce(s.inputs_max_at, 0) + 1),
         inputs_rev    = coalesce(s.inputs_rev, 0) + 1
   where s.id = p_session_id
  returning s.inputs_max_at, s.inputs_rev into v_at, v_rev;
  if v_rev is null then
    return;
  end if;

  insert into public.player_inputs (session_id, player_id, kind, key, value, at, seq)
  values (p_session_id, p_player_id, p_kind, p_slot_key || p_suffix || v_at || '|' || p_device, p_value, v_at, p_seq)
  on conflict (session_id, player_id, kind, key) do nothing;

  inputs_rev := v_rev;
  stored_at := v_at;
  return next;
end;
$$;

revoke all on function public.submit_player_input_ordered(text, text, text, text, text, text, jsonb, bigint, integer) from public, anon, authenticated;
grant execute on function public.submit_player_input_ordered(text, text, text, text, text, text, jsonb, bigint, integer) to service_role;

-- Ordered input times that never leave their window (additive; safe to re-run).
-- Replaces the use of submit_player_input_ordered (left in place, unused). An input's
-- stored `at` is its true arrival time, moved later only to come after the newest
-- stored input (+1 ms) and never past p_latest_at (its own window deadline - 1 ms,
-- computed by the server; equal to p_at for inputs whose time must not move).
create or replace function public.submit_player_input_capped(
  p_session_id text, p_player_id text, p_kind text, p_slot_key text, p_suffix text, p_device text,
  p_value jsonb, p_at bigint, p_latest_at bigint, p_seq integer
)
returns table (inputs_rev integer, stored_at bigint)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_max bigint;
  v_at  bigint;
  v_rev integer;
begin
  select coalesce(s.inputs_max_at, 0) into v_max
    from public.sessions s where s.id = p_session_id
    for update;
  if not found then
    return;
  end if;
  v_at := least(greatest(p_at, v_max + 1), greatest(p_at, p_latest_at));

  update public.sessions s
     set inputs_max_at = greatest(coalesce(s.inputs_max_at, 0), v_at),
         inputs_rev    = coalesce(s.inputs_rev, 0) + 1
   where s.id = p_session_id
  returning s.inputs_rev into v_rev;

  insert into public.player_inputs (session_id, player_id, kind, key, value, at, seq)
  values (p_session_id, p_player_id, p_kind, p_slot_key || p_suffix || v_at || '|' || p_device, p_value, v_at, p_seq)
  on conflict (session_id, player_id, kind, key) do nothing;

  inputs_rev := v_rev;
  stored_at := v_at;
  return next;
end;
$$;

revoke all on function public.submit_player_input_capped(text, text, text, text, text, text, jsonb, bigint, bigint, integer) from public, anon, authenticated;
grant execute on function public.submit_player_input_capped(text, text, text, text, text, text, jsonb, bigint, bigint, integer) to service_role;

-- ---------------------------------------------------------------------------
-- House party mode (TECH_SPEC 17.9), added 1 Dec 2026. Additive and idempotent.
-- Sealed question sets keep their metadata (code, hash of the author's edit key) in
-- question_sets.meta; blind draws remember which questions each party used.
-- ---------------------------------------------------------------------------
alter table public.question_sets add column if not exists meta jsonb;

create table if not exists public.question_usage (
  question_id  text primary key,
  last_used_at bigint not null,
  uses         integer not null default 1
);
alter table public.question_usage enable row level security;
-- No policies: only the server (service role) reads or writes it.

-- ---------------------------------------------------------------------------
-- Database self-check (added 5 Dec 2026). Read-only: given the function names the
-- server needs, returns those that do not exist. The console warns before a game
-- when anything is missing. Columns are checked by the server with empty selects.
-- ---------------------------------------------------------------------------
create or replace function public.traitors_schema_check(p_functions text[])
returns text[]
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(array_agg(f order by f), '{}')
  from unnest(p_functions) as f
  where not exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = f
  );
$$;

revoke all on function public.traitors_schema_check(text[]) from public, anon, authenticated;
grant execute on function public.traitors_schema_check(text[]) to service_role;
