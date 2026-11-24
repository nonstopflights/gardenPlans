-- Seed trays (data contract 1.4.0) for PostgREST.
--
-- Run once as a database owner, after db/002_seeds_journal_photos.sql:
--   psql "<connection string>" -v schema=api -f db/003_trays.sql
-- `schema` is the schema PostgREST exposes (db-schemas); it defaults to `api`.
-- Safe to run again: the table is created if missing, functions are replaced.
--
-- Shape: the same JSON as data/trays.json, read and written as a whole list like the
-- seeds in 002. Each save is one transaction and keeps the replaced version in
-- garden_history (kind 'trays'). A tray's cells stay one JSON array; the app's
-- validator checks cell indexes and seed ids before a save.

\set ON_ERROR_STOP on
\if :{?schema}
\else
  \set schema api
\endif

begin;

set local search_path to :"schema";

create table if not exists seed_trays (
  id         text primary key check (id ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  position   int  not null,
  name       text not null check (btrim(name) <> ''),
  sown       date not null,
  rows       int  not null check (rows between 1 and 24),
  cols       int  not null check (cols between 1 and 24),
  cells      jsonb not null default '[]'::jsonb check (jsonb_typeof(cells) = 'array'),
  notes      text,
  updated_at timestamptz not null default now()
);

create or replace function garden_trays() returns jsonb
language sql stable as $$
  select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
           'id', id, 'name', name, 'sown', to_char(sown, 'YYYY-MM-DD'),
           'rows', rows, 'cols', cols, 'notes', notes))
         || jsonb_build_object('cells', cells)
         order by position), '[]'::jsonb)
  from seed_trays
$$;

create or replace function save_trays(items jsonb) returns jsonb
language plpgsql security definer
set search_path from current as $$
begin
  if jsonb_typeof(items) <> 'array' then
    raise exception 'items must be a JSON array of trays';
  end if;
  if exists (select 1 from seed_trays) then
    insert into garden_history(kind, data) values ('trays', garden_trays());
  end if;

  delete from seed_trays
  where id not in (select x->>'id' from jsonb_array_elements(items) x);

  insert into seed_trays as s (id, position, name, sown, rows, cols, cells, notes, updated_at)
  select x->>'id', t.ord, x->>'name', (x->>'sown')::date,
         (x->>'rows')::int, (x->>'cols')::int,
         coalesce(x->'cells', '[]'::jsonb), nullif(x->>'notes', ''), now()
  from jsonb_array_elements(items) with ordinality as t(x, ord)
  on conflict (id) do update set
    position = excluded.position, name = excluded.name, sown = excluded.sown,
    rows = excluded.rows, cols = excluded.cols, cells = excluded.cells, notes = excluded.notes,
    updated_at = case when (s.name, s.sown, s.rows, s.cols, s.cells, s.notes, s.position)
                      is distinct from
                      (excluded.name, excluded.sown, excluded.rows, excluded.cols,
                       excluded.cells, excluded.notes, excluded.position)
                      then now() else s.updated_at end;

  return garden_trays();
end $$;

grant select on seed_trays to garden_user;
revoke execute on function garden_trays(), save_trays(jsonb) from public;
grant execute on function garden_trays(), save_trays(jsonb) to garden_user;

commit;

-- Tell PostgREST to pick up the new table and functions.
notify pgrst, 'reload schema';
