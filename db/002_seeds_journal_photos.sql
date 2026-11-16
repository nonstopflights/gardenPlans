-- Seed library, journal and photo index (data contract 1.3.0) for PostgREST.
--
-- Run once as a database owner, after db/001_garden.sql:
--   psql "<connection string>" -v schema=api -f db/002_seeds_journal_photos.sql
-- `schema` is the schema PostgREST exposes (db-schemas); it defaults to `api`.
-- Safe to run again: tables and columns are created if missing, functions are replaced.
--
-- Shape: the same JSON as data/seeds.json, data/journal.json and data/photos.json,
-- read and written through whole-list functions like the plants in 001. Each save is
-- one transaction and keeps the replaced version in garden_history (kind 'seeds',
-- 'journal' or 'photos'). Photo files are not stored here: they stay in media/photos/
-- on the Mac, and the server keeps only the index.
--
-- Also adds the optional `seed` id to plants (garden_plants / save_plants replaced).
-- Cross-file references (bed, plant, seed, photo ids) are checked by the app's
-- validator before a save, as in 001; there are no foreign keys because each list is
-- replaced as a whole.

\set ON_ERROR_STOP on
\if :{?schema}
\else
  \set schema api
\endif

begin;

set local search_path to :"schema";

-- Tables ---------------------------------------------------------------------

create table if not exists seeds (
  id         text primary key check (id ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  position   int  not null,
  name       text not null check (btrim(name) <> ''),
  variety    text not null default '',
  family     text not null default '',
  height     text check (height in ('short', 'medium', 'tall')),
  status     text not null check (status in ('current', 'want', 'past')),
  notes      text,
  updated_at timestamptz not null default now()
);

create table if not exists journal_entries (
  id         text primary key check (id ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  position   int  not null,
  date       date not null,
  bed        text,
  plant      text,
  seed       text,
  text       text not null check (btrim(text) <> ''),
  photos     text[],
  updated_at timestamptz not null default now()
);

create table if not exists photos (
  id         text primary key check (id ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  position   int  not null,
  file       text not null check (file ~ '^[^/\\]+$'),
  taken_on   date not null,
  bed        text,
  seed       text,
  caption    text,
  source     text,
  updated_at timestamptz not null default now()
);

alter table plants add column if not exists seed text;

-- Reads (optional keys are left out when null, as in the files) --------------

create or replace function garden_seeds() returns jsonb
language sql stable as $$
  select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
           'id', id, 'name', name, 'variety', variety, 'family', family,
           'height', height, 'status', status, 'notes', notes))
         order by position), '[]'::jsonb)
  from seeds
$$;

create or replace function garden_journal() returns jsonb
language sql stable as $$
  select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
           'id', id, 'date', to_char(date, 'YYYY-MM-DD'), 'bed', bed, 'plant', plant,
           'seed', seed, 'text', text, 'photos', to_jsonb(photos)))
         order by position), '[]'::jsonb)
  from journal_entries
$$;

create or replace function garden_photos() returns jsonb
language sql stable as $$
  select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
           'id', id, 'file', file, 'takenOn', to_char(taken_on, 'YYYY-MM-DD'),
           'bed', bed, 'seed', seed, 'caption', caption, 'source', source))
         order by position), '[]'::jsonb)
  from photos
$$;

-- garden_plants from 001, now with the optional seed id.
create or replace function garden_plants() returns jsonb
language sql stable as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', id, 'name', name, 'variety', variety, 'family', family,
           'tray', tray, 'height', height, 'seedsReady', seeds_ready,
           'bed', bed, 'season', season, 'notes', notes)
         || case when seed is null then '{}'::jsonb else jsonb_build_object('seed', seed) end
         order by position), '[]'::jsonb)
  from plants
$$;

-- Writes (whole-list saves, one transaction each) ----------------------------

create or replace function save_seeds(items jsonb) returns jsonb
language plpgsql security definer
set search_path from current as $$
begin
  if jsonb_typeof(items) <> 'array' then
    raise exception 'items must be a JSON array of seeds';
  end if;
  if exists (select 1 from seeds) then
    insert into garden_history(kind, data) values ('seeds', garden_seeds());
  end if;

  delete from seeds
  where id not in (select x->>'id' from jsonb_array_elements(items) x);

  insert into seeds as s (id, position, name, variety, family, height, status, notes, updated_at)
  select x->>'id', t.ord, x->>'name',
         coalesce(x->>'variety', ''), coalesce(x->>'family', ''),
         x->>'height', x->>'status', nullif(x->>'notes', ''), now()
  from jsonb_array_elements(items) with ordinality as t(x, ord)
  on conflict (id) do update set
    position = excluded.position, name = excluded.name, variety = excluded.variety,
    family = excluded.family, height = excluded.height, status = excluded.status,
    notes = excluded.notes,
    updated_at = case when (s.name, s.variety, s.family, s.height, s.status, s.notes, s.position)
                      is distinct from
                      (excluded.name, excluded.variety, excluded.family, excluded.height,
                       excluded.status, excluded.notes, excluded.position)
                      then now() else s.updated_at end;

  return garden_seeds();
end $$;

create or replace function save_journal(items jsonb) returns jsonb
language plpgsql security definer
set search_path from current as $$
begin
  if jsonb_typeof(items) <> 'array' then
    raise exception 'items must be a JSON array of journal entries';
  end if;
  if exists (select 1 from journal_entries) then
    insert into garden_history(kind, data) values ('journal', garden_journal());
  end if;

  delete from journal_entries
  where id not in (select x->>'id' from jsonb_array_elements(items) x);

  insert into journal_entries as j (id, position, date, bed, plant, seed, text, photos, updated_at)
  select x->>'id', t.ord, (x->>'date')::date, x->>'bed', x->>'plant', x->>'seed', x->>'text',
         case when jsonb_typeof(x->'photos') = 'array'
              then array(select jsonb_array_elements_text(x->'photos')) end,
         now()
  from jsonb_array_elements(items) with ordinality as t(x, ord)
  on conflict (id) do update set
    position = excluded.position, date = excluded.date, bed = excluded.bed,
    plant = excluded.plant, seed = excluded.seed, text = excluded.text, photos = excluded.photos,
    updated_at = case when (j.date, j.bed, j.plant, j.seed, j.text, j.photos, j.position)
                      is distinct from
                      (excluded.date, excluded.bed, excluded.plant, excluded.seed,
                       excluded.text, excluded.photos, excluded.position)
                      then now() else j.updated_at end;

  return garden_journal();
end $$;

create or replace function save_photos(items jsonb) returns jsonb
language plpgsql security definer
set search_path from current as $$
begin
  if jsonb_typeof(items) <> 'array' then
    raise exception 'items must be a JSON array of photos';
  end if;
  if exists (select 1 from photos) then
    insert into garden_history(kind, data) values ('photos', garden_photos());
  end if;

  delete from photos
  where id not in (select x->>'id' from jsonb_array_elements(items) x);

  insert into photos as p (id, position, file, taken_on, bed, seed, caption, source, updated_at)
  select x->>'id', t.ord, x->>'file', (x->>'takenOn')::date, x->>'bed', x->>'seed',
         nullif(x->>'caption', ''), nullif(x->>'source', ''), now()
  from jsonb_array_elements(items) with ordinality as t(x, ord)
  on conflict (id) do update set
    position = excluded.position, file = excluded.file, taken_on = excluded.taken_on,
    bed = excluded.bed, seed = excluded.seed, caption = excluded.caption, source = excluded.source,
    updated_at = case when (p.file, p.taken_on, p.bed, p.seed, p.caption, p.source, p.position)
                      is distinct from
                      (excluded.file, excluded.taken_on, excluded.bed, excluded.seed,
                       excluded.caption, excluded.source, excluded.position)
                      then now() else p.updated_at end;

  return garden_photos();
end $$;

-- save_plants from 001, now storing the optional seed id.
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
                           seeds_ready, bed, season, seed, notes, updated_at)
  select x->>'id', t.ord, x->>'name',
         coalesce(x->>'variety', ''), coalesce(x->>'family', ''),
         (x->>'tray')::int, x->>'height',
         coalesce((x->>'seedsReady')::boolean, false),
         x->>'bed', x->>'season', nullif(x->>'seed', ''), nullif(x->>'notes', ''), now()
  from jsonb_array_elements(items) with ordinality as t(x, ord)
  on conflict (id) do update set
    position = excluded.position, name = excluded.name, variety = excluded.variety,
    family = excluded.family, tray = excluded.tray, height = excluded.height,
    seeds_ready = excluded.seeds_ready, bed = excluded.bed, season = excluded.season,
    seed = excluded.seed, notes = excluded.notes,
    updated_at = case when (p.name, p.variety, p.family, p.tray, p.height, p.seeds_ready,
                            p.bed, p.season, p.seed, p.notes, p.position)
                      is distinct from
                      (excluded.name, excluded.variety, excluded.family, excluded.tray,
                       excluded.height, excluded.seeds_ready, excluded.bed, excluded.season,
                       excluded.seed, excluded.notes, excluded.position)
                      then now() else p.updated_at end;

  return garden_plants();
end $$;

-- Access: as in 001, the API role reads tables and calls the functions; writes only
-- go through the save functions.
grant select on seeds, journal_entries, photos to garden_user;
revoke execute on function garden_seeds(), garden_journal(), garden_photos(),
                           save_seeds(jsonb), save_journal(jsonb), save_photos(jsonb) from public;
grant execute on function garden_seeds(), garden_journal(), garden_photos(),
                          save_seeds(jsonb), save_journal(jsonb), save_photos(jsonb) to garden_user;

commit;

-- Tell PostgREST to pick up the new tables and functions.
notify pgrst, 'reload schema';
