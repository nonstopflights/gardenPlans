-- Garden app tables and API for PostgREST (api.elchert.net).
--
-- Run once as a database owner:
--   psql "<connection string>" -v schema=api -f db/001_garden.sql
-- `schema` is the schema PostgREST exposes (db-schemas); it defaults to `api`.
-- Safe to run again: tables are created if missing, functions are replaced.
--
-- Shape: the app reads and writes the same JSON as data/plants.json and
-- data/planting.json, through four functions. Each save is one transaction and
-- keeps the previous version in garden_history (the database's edit history, as
-- git is for the data/ folder). Static facts (beds, sun hours, terrain) stay
-- bundled in the app.

\set ON_ERROR_STOP on
\if :{?schema}
\else
  \set schema api
\endif

begin;

create schema if not exists :"schema";
set local search_path to :"schema";

do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'garden_user') then
    create role garden_user nologin;
  end if;
end $$;

-- Tables ---------------------------------------------------------------------

create table if not exists plants (
  id          text primary key check (id ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  position    int  not null,
  name        text not null check (btrim(name) <> ''),
  variety     text not null default '',
  family      text not null default '',
  tray        int  check (tray >= 1),
  height      text check (height in ('short', 'medium', 'tall')),
  seeds_ready boolean not null default false,
  bed         text not null,
  season      text not null check (season in ('spring', 'summer', 'fall')),
  notes       text,
  updated_at  timestamptz not null default now()
);

create table if not exists season_plans (
  year       int primary key,
  seasons    text[] not null default '{spring,summer,fall}',
  updated_at timestamptz not null default now()
);

-- One row per bed; each season slot is the contract's {"crop": ...} or
-- {"resting": true, "note": ...} object.
create table if not exists bed_plans (
  year     int  not null references season_plans on delete cascade,
  bed      text not null,
  position int  not null,
  height   text not null check (height in ('short', 'medium', 'tall')),
  spring   jsonb not null,
  summer   jsonb not null,
  fall     jsonb not null,
  primary key (year, bed)
);

create table if not exists garden_history (
  id    bigserial primary key,
  at    timestamptz not null default now(),
  kind  text not null,          -- 'plants' or 'planting'
  data  jsonb not null          -- the version that was replaced
);

-- Reads ----------------------------------------------------------------------

create or replace function garden_plants() returns jsonb
language sql stable as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', id, 'name', name, 'variety', variety, 'family', family,
           'tray', tray, 'height', height, 'seedsReady', seeds_ready,
           'bed', bed, 'season', season, 'notes', notes)
         order by position), '[]'::jsonb)
  from plants
$$;

-- The plan for `year`, or the latest year when null. Null when there is none.
create or replace function garden_planting(year int default null) returns jsonb
language sql stable as $$
  select jsonb_build_object(
           'year', p.year,
           'seasons', to_jsonb(p.seasons),
           'beds', coalesce((
             select jsonb_agg(jsonb_build_object(
                      'id', b.bed, 'height', b.height,
                      'spring', b.spring, 'summer', b.summer, 'fall', b.fall)
                    order by b.position)
             from bed_plans b where b.year = p.year), '[]'::jsonb))
  from season_plans p
  where p.year = coalesce(garden_planting.year, (select max(year) from season_plans))
$$;

-- Writes (whole-list saves, one transaction each) ----------------------------

create or replace function save_plants(items jsonb) returns jsonb
language plpgsql security definer
set search_path from current as $$
begin
  if jsonb_typeof(items) <> 'array' then
    raise exception 'items must be a JSON array of plants';
  end if;
  if exists (select 1 from plants) then
    insert into garden_history(kind, data) values ('plants', garden_plants());
  end if;

  delete from plants
  where id not in (select x->>'id' from jsonb_array_elements(items) x);

  insert into plants as p (id, position, name, variety, family, tray, height,
                           seeds_ready, bed, season, notes, updated_at)
  select x->>'id', t.ord, x->>'name',
         coalesce(x->>'variety', ''), coalesce(x->>'family', ''),
         (x->>'tray')::int, x->>'height',
         coalesce((x->>'seedsReady')::boolean, false),
         x->>'bed', x->>'season', nullif(x->>'notes', ''), now()
  from jsonb_array_elements(items) with ordinality as t(x, ord)
  on conflict (id) do update set
    position = excluded.position, name = excluded.name, variety = excluded.variety,
    family = excluded.family, tray = excluded.tray, height = excluded.height,
    seeds_ready = excluded.seeds_ready, bed = excluded.bed, season = excluded.season,
    notes = excluded.notes,
    updated_at = case when (p.name, p.variety, p.family, p.tray, p.height, p.seeds_ready,
                            p.bed, p.season, p.notes, p.position)
                      is distinct from
                      (excluded.name, excluded.variety, excluded.family, excluded.tray,
                       excluded.height, excluded.seeds_ready, excluded.bed, excluded.season,
                       excluded.notes, excluded.position)
                      then now() else p.updated_at end;

  return garden_plants();
end $$;

create or replace function save_planting(plan jsonb) returns jsonb
language plpgsql security definer
set search_path from current as $$
declare
  y int := (plan->>'year')::int;
  previous jsonb := garden_planting(y);
begin
  if y is null or jsonb_typeof(plan->'beds') <> 'array' then
    raise exception 'plan needs a year and a beds array';
  end if;
  if previous is not null then
    insert into garden_history(kind, data) values ('planting', previous);
  end if;

  insert into season_plans(year, seasons)
  values (y, array(select jsonb_array_elements_text(
                 coalesce(plan->'seasons', '["spring","summer","fall"]'))))
  on conflict (year) do update set seasons = excluded.seasons, updated_at = now();

  delete from bed_plans
  where year = y and bed not in (select b->>'id' from jsonb_array_elements(plan->'beds') b);

  insert into bed_plans(year, bed, position, height, spring, summer, fall)
  select y, b->>'id', t.ord, b->>'height', b->'spring', b->'summer', b->'fall'
  from jsonb_array_elements(plan->'beds') with ordinality as t(b, ord)
  on conflict (year, bed) do update set
    position = excluded.position, height = excluded.height,
    spring = excluded.spring, summer = excluded.summer, fall = excluded.fall;

  update season_plans set updated_at = now() where year = y;
  return garden_planting(y);
end $$;

-- Access: the API role reads tables and calls the functions; writes only go
-- through the save functions.
grant usage on schema :"schema" to garden_user;
grant select on plants, season_plans, bed_plans, garden_history to garden_user;
revoke execute on function garden_plants(), garden_planting(int),
                           save_plants(jsonb), save_planting(jsonb) from public;
grant execute on function garden_plants(), garden_planting(int),
                          save_plants(jsonb), save_planting(jsonb) to garden_user;

commit;

-- Tell PostgREST to pick up the new tables and functions.
notify pgrst, 'reload schema';
