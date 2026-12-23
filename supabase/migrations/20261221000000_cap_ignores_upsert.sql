-- The activity cap must not fire for a row that already exists.
--
-- Logging an activity upserts its playbook row. A BEFORE INSERT trigger runs
-- before Postgres looks for the conflict, so `cap_playbook()` saw an eleventh
-- row arriving, retired the least-used of the ten, and then the insert turned
-- into an update and nothing was added. Every lever with ten activities lost
-- one the next time any of them was logged (reported from a device, 2026-12-21).
--
-- Only the early return in the middle is new. Still never raises: see
-- 20260803010000_activity_cap.sql for why that matters.
create or replace function public.cap_playbook()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  over int;
begin
  -- Archiving something never pushes a list over its own limit.
  if new.archived then
    return new;
  end if;

  -- This insert will hit `unique (user_id, lever, label)` and become an update.
  -- The list is not growing, so there is nothing to make room for.
  if tg_op = 'INSERT' and exists (
    select 1
      from public.playbook
     where user_id = new.user_id
       and lever = new.lever
       and label = new.label
  ) then
    return new;
  end if;

  -- How many would be over the line once this row is counted. `id <> new.id`
  -- so an UPDATE that merely un-archives a row does not count itself twice.
  select count(*) - (10 - 1)
    into over
    from public.playbook
   where user_id = new.user_id
     and lever = new.lever
     and archived = false
     and id <> new.id;

  if over > 0 then
    update public.playbook
       set archived = true
     where id in (
       select id
         from public.playbook
        where user_id = new.user_id
          and lever = new.lever
          and archived = false
          and id <> new.id
        -- The mirror of the ranking order: least entrenched goes first.
        -- Pinned rows sort last, so one is only ever retired when there is
        -- literally nothing else left.
        order by is_pinned asc, use_count asc, last_used_at asc nulls first, created_at asc
        limit over
     );
  end if;

  return new;
end $$;
