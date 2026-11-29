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
