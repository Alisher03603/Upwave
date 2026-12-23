-- Keep ordinary activity out of the owner-facing violations journal.
begin;
create or replace function upwave_shield.recent_events(p_limit integer default 50) returns jsonb
language sql security definer set search_path=upwave_shield, public, pg_catalog as $$
    select case when upwave_shield.is_owner() then coalesce(jsonb_agg(to_jsonb(e) order by e.created_at desc),'[]'::jsonb)
        else '[]'::jsonb end from (select * from upwave_shield.events
        where details ? 'hits' or kind in ('duplicate','suspicious')
        order by created_at desc limit least(greatest(p_limit,1),200)) e
$$;
commit;
