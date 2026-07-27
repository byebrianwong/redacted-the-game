-- REDACTED — initial schema.
--
-- This project shares a Supabase instance with other side projects, so every
-- object here is prefixed `redacted_` and the migration is self-contained: it
-- creates no extensions, touches no shared schema, and drops nothing.
--
-- SECURITY MODEL
-- --------------
-- Row Level Security is enabled on every table with NO policies granted to
-- `anon` or `authenticated`. That is deliberate and is the whole design: it
-- denies all direct client reads and writes. The only way into this data is a
-- Next.js route handler holding the service role key, which shapes each
-- response per player role (see src/lib/game/view.ts).
--
-- This matters because several columns are round-losing if leaked:
--   redacted_rounds.secret_word
--   redacted_clues.original_text / was_erased / was_swapped / slot_index
--   redacted_actions.*
--
-- Live sync therefore does NOT use postgres_changes — that would require
-- granting clients SELECT on these tables. It uses Realtime *broadcast*
-- instead: the server sends a contentless "this room changed" nudge and every
-- client refetches its own role-shaped view over HTTP.

-- ---------------------------------------------------------------------------
-- rooms
-- ---------------------------------------------------------------------------
create table if not exists public.redacted_rooms (
  id            uuid primary key,
  code          text        not null unique,
  host_id       uuid        not null,
  status        text        not null default 'lobby'
                            check (status in ('lobby', 'playing', 'finished')),
  preset        text        not null default 'standard',
  config        jsonb       not null,
  used_words    text[]      not null default '{}',
  score_red     integer     not null default 0,
  score_blue    integer     not null default 0,
  round_number  integer     not null default 0,
  total_rounds  integer     not null default 0,
  guess_turns   jsonb       not null default '{"red":0,"blue":0}'::jsonb,
  sabotage_turns jsonb      not null default '{"red":0,"blue":0}'::jsonb,
  created_at_ms bigint      not null,
  created_at    timestamptz not null default now()
);

create index if not exists redacted_rooms_code_idx on public.redacted_rooms (code);
create index if not exists redacted_rooms_created_idx on public.redacted_rooms (created_at);

-- ---------------------------------------------------------------------------
-- players
-- ---------------------------------------------------------------------------
create table if not exists public.redacted_players (
  id           uuid primary key,
  room_id      uuid    not null references public.redacted_rooms (id) on delete cascade,
  name         text    not null,
  avatar       text    not null default '🕵️',
  team         text    check (team in ('red', 'blue')),
  is_host      boolean not null default false,
  connected    boolean not null default true,
  last_seen_ms bigint  not null,
  joined_at_ms bigint  not null
);

create index if not exists redacted_players_room_idx on public.redacted_players (room_id);

-- ---------------------------------------------------------------------------
-- rounds
-- ---------------------------------------------------------------------------
create table if not exists public.redacted_rounds (
  id                 uuid    primary key,
  room_id            uuid    not null references public.redacted_rooms (id) on delete cascade,
  round_number       integer not null,
  guessing_team      text    not null check (guessing_team in ('red', 'blue')),
  clue_giver_id      uuid    not null,
  guesser_id         uuid    not null,
  lead_saboteur_id   uuid    not null,
  -- NEVER leaves the server except to the Clue-giver, and to everyone at REVEAL.
  secret_word        text    not null,
  slot_count         integer not null,
  phase              text    not null
                             check (phase in ('lobby','deal','clues','sabotage','guess','reveal','game_over')),
  phase_deadline_ms  bigint  not null,
  is_tiebreak        boolean not null default false,
  clues_submitted    boolean not null default false,
  sabotage_submitted boolean not null default false,
  outcome            jsonb,
  created_at_ms      bigint  not null,
  unique (room_id, round_number)
);

create index if not exists redacted_rounds_room_idx
  on public.redacted_rounds (room_id, round_number desc);

-- ---------------------------------------------------------------------------
-- clues
--
-- `original_text` and the was_* flags are the tamper secret. `displayed_text`
-- and `display_index` are the only columns a Guesser's payload is built from.
-- ---------------------------------------------------------------------------
create table if not exists public.redacted_clues (
  id             uuid    primary key,
  round_id       uuid    not null references public.redacted_rounds (id) on delete cascade,
  slot_index     integer not null,
  original_text  text    not null,
  display_index  integer not null,
  displayed_text text,
  was_erased     boolean not null default false,
  was_swapped    boolean not null default false,
  unique (round_id, slot_index)
);

create index if not exists redacted_clues_round_idx on public.redacted_clues (round_id);

-- ---------------------------------------------------------------------------
-- actions
-- ---------------------------------------------------------------------------
create table if not exists public.redacted_actions (
  id            uuid    primary key,
  round_id      uuid    not null references public.redacted_rounds (id) on delete cascade,
  action_type   text    not null check (action_type in ('erase', 'swap', 'reorder', 'pass')),
  payload       jsonb,
  created_at_ms bigint  not null
);

create index if not exists redacted_actions_round_idx on public.redacted_actions (round_id);

-- ---------------------------------------------------------------------------
-- guesses
-- ---------------------------------------------------------------------------
create table if not exists public.redacted_guesses (
  id             uuid    primary key,
  round_id       uuid    not null references public.redacted_rounds (id) on delete cascade,
  text           text    not null,
  attempt_number integer not null,
  correct        boolean not null default false,
  created_at_ms  bigint  not null,
  unique (round_id, attempt_number)
);

create index if not exists redacted_guesses_round_idx on public.redacted_guesses (round_id);

-- ---------------------------------------------------------------------------
-- challenges (at most one per round)
-- ---------------------------------------------------------------------------
create table if not exists public.redacted_challenges (
  round_id           uuid    primary key references public.redacted_rounds (id) on delete cascade,
  id                 uuid    not null,
  flagged_slot_index integer not null,
  successful         boolean not null default false,
  revealed_order     integer[],
  revealed_original  text,
  created_at_ms      bigint  not null
);

-- ---------------------------------------------------------------------------
-- RLS: deny-all by default. No policies are created for anon/authenticated,
-- so every direct client query returns zero rows and every write is rejected.
-- The service role bypasses RLS entirely — that is the only path in.
-- ---------------------------------------------------------------------------
alter table public.redacted_rooms      enable row level security;
alter table public.redacted_players    enable row level security;
alter table public.redacted_rounds     enable row level security;
alter table public.redacted_clues      enable row level security;
alter table public.redacted_actions    enable row level security;
alter table public.redacted_guesses    enable row level security;
alter table public.redacted_challenges enable row level security;

alter table public.redacted_rooms      force row level security;
alter table public.redacted_players    force row level security;
alter table public.redacted_rounds     force row level security;
alter table public.redacted_clues      force row level security;
alter table public.redacted_actions    force row level security;
alter table public.redacted_guesses    force row level security;
alter table public.redacted_challenges force row level security;

-- Belt and braces: revoke the default grants the `public` role carries so a
-- future policy added by mistake cannot open these up on its own.
revoke all on public.redacted_rooms      from anon, authenticated;
revoke all on public.redacted_players    from anon, authenticated;
revoke all on public.redacted_rounds     from anon, authenticated;
revoke all on public.redacted_clues      from anon, authenticated;
revoke all on public.redacted_actions    from anon, authenticated;
revoke all on public.redacted_guesses    from anon, authenticated;
revoke all on public.redacted_challenges from anon, authenticated;

-- ---------------------------------------------------------------------------
-- Housekeeping. No cron is configured; call this manually or from a scheduled
-- job if the instance starts collecting abandoned rooms.
-- ---------------------------------------------------------------------------
create or replace function public.redacted_cleanup_old_rooms(older_than interval default '24 hours')
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  deleted integer;
begin
  delete from public.redacted_rooms
  where created_at < now() - older_than;
  get diagnostics deleted = row_count;
  return deleted;
end;
$$;

revoke all on function public.redacted_cleanup_old_rooms(interval) from anon, authenticated;
