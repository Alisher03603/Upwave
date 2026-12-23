-- Publish inserts to the existing Realtime subscriber. Keep message RLS intact.
begin;
set local lock_timeout = '4s';
do $$
begin
    if not (select relrowsecurity from pg_class where oid='public.messages'::regclass)
        or not exists (select from pg_policies where schemaname='public' and tablename='messages'
                       and policyname='upwave_message_read_guard' and permissive='RESTRICTIVE') then
        raise exception 'Message visibility policy is required';
    end if;
    if not exists (select from pg_publication_tables where pubname='supabase_realtime'
                   and schemaname='public' and tablename='messages') then
        alter publication supabase_realtime add table public.messages;
    end if;
end $$;
commit;
