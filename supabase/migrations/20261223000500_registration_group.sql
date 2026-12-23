begin;
set local lock_timeout = '4s';

-- bright-api inserts chat_members as service_role during registration.
-- The group RPCs already maintain both tables themselves.
create function upwave_groups.registration_member() returns trigger
language plpgsql security definer set search_path = pg_catalog as $$
begin
    insert into upwave_groups.people(gid,uid) values(new.chat_id,new.user_id)
    on conflict (gid,uid) do nothing;
    if found then
        update upwave_groups.spaces set revision=revision+1 where id=new.chat_id;
    end if;
    return new;
end;
$$;
revoke all on function upwave_groups.registration_member() from public, anon, authenticated;

create trigger upwave_registration_member after insert on public.chat_members
for each row when (current_user = 'service_role' and new.chat_id='92fa841a-a786-42fe-8f46-68bd795208c6')
execute function upwave_groups.registration_member();

-- Restore missing group records only for existing members of the registration group.
with restored as (
    insert into upwave_groups.people(gid,uid)
    select chat_id,user_id from public.chat_members
    where chat_id='92fa841a-a786-42fe-8f46-68bd795208c6'
    on conflict (gid,uid) do nothing
    returning gid
)
update upwave_groups.spaces set revision=revision+1 where id in (select gid from restored);

commit;
