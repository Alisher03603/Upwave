begin;
set local lock_timeout = '5s';
create table upwave_chat.inbox (
    uid uuid not null, cid uuid not null,
    primary key(uid,cid),
    foreign key(cid,uid) references public.chat_members(chat_id,user_id) on delete cascade,
    saved boolean not null default false,
    folder text not null default 'all' check(folder in ('all','direct','group','channel')),
    compact boolean not null default false,
    archived boolean not null default false,
    removed boolean not null default false,
    marked boolean not null default false,
    quiet_until timestamptz,
    slot smallint check(slot between 1 and 5),
    unique(uid,slot) deferrable initially deferred
);
create unique index inbox_saved_user on upwave_chat.inbox(uid) where saved;
create unique index inbox_saved_chat on upwave_chat.inbox(cid) where saved;

-- No chat identifiers or content in the notification stream.
create table public.upwave_inbox_events (
    uid uuid primary key references public.profiles on delete cascade,
    revision bigint not null default 1
);
alter table public.upwave_inbox_events enable row level security;
revoke all on public.upwave_inbox_events from public,anon,authenticated;
grant select on public.upwave_inbox_events to authenticated;
create policy my_inbox_events on public.upwave_inbox_events for select to authenticated using(uid=(select auth.uid()));
do $$ begin
    if exists(select from pg_publication where pubname='supabase_realtime' and not puballtables) then
        alter publication supabase_realtime add table public.upwave_inbox_events;
    end if;
end $$;

-- Invalidate only the owner's list on a read receipt, clear or profile photo change.
create function upwave_chat.invalidate_inbox() returns trigger language plpgsql security definer set search_path='' as $$
declare u uuid;
begin
    if tg_table_name='profiles' then u:=new.id; else u:=new.user_id; end if;
    insert into public.upwave_inbox_events as e(uid) values(u)
        on conflict(uid) do update set revision=e.revision+1;
    return new;
end $$;
revoke all on function upwave_chat.invalidate_inbox() from public,anon,authenticated;
create trigger upwave_read_sync after insert or update on upwave_chat.positions
    for each row execute function upwave_chat.invalidate_inbox();
create trigger upwave_avatar_sync after update of avatar_url on public.profiles
    for each row when (old.avatar_url is distinct from new.avatar_url)
    execute function upwave_chat.invalidate_inbox();

create function upwave_chat.make_saved(u uuid) returns void language plpgsql security definer set search_path='' as $$
declare c uuid;
begin
    insert into public.chats(type) values('direct') returning id into c;
    insert into public.chat_members(chat_id,user_id) values(c,u);
    insert into upwave_chat.inbox(uid,cid,saved) values(u,c,true);
end $$;
create function upwave_chat.new_profile() returns trigger language plpgsql security definer set search_path='' as $$
begin
    perform upwave_chat.make_saved(new.id);
    return new;
end $$;
create trigger upwave_saved after insert on public.profiles for each row execute function upwave_chat.new_profile();
do $$ declare u uuid;
begin
    for u in select id from public.profiles loop
        perform upwave_chat.make_saved(u);
    end loop;
end $$;

create function upwave_chat.guard_saved() returns trigger language plpgsql security definer set search_path='' as $$
begin
    if exists(select from upwave_chat.inbox where cid=new.chat_id and saved and uid<>new.user_id)
        then raise exception 'private_chat'; end if;
    return new;
end $$;
create trigger upwave_private before insert or update on public.chat_members for each row execute function upwave_chat.guard_saved();
revoke all on function upwave_chat.make_saved(uuid),upwave_chat.new_profile(),upwave_chat.guard_saved() from public,anon,authenticated;

create function public.upwave_inbox(p_chat uuid default null,p_action text default 'list',p_value text default '')
returns jsonb language plpgsql security definer set search_path=pg_catalog,upwave_chat,pg_temp as $$
declare
    u uuid:=auth.uid(); c uuid:=p_chat; pref inbox%rowtype; n int; adjacent int; mid uuid;
begin
    if u is null then raise exception 'access_denied'; end if;
    if p_action='list' then
        return (select coalesce(jsonb_agg(jsonb_build_object(
            'id',m.chat_id,'saved',coalesce(i.saved,false),'folder',i.folder,'compact',i.compact,
            'avatar',case when i.saved then f.avatar_url end,
            'channel',coalesce(not (s.rights->'member' ? 'send'),false),
            'slot',i.slot,'quietUntil',i.quiet_until,'archived',i.archived,'removed',i.removed,
            'marked',i.marked,'cleared',p.cleared_at,
            'unread',(select count(*) from public.messages t where t.chat_id=m.chat_id and t.sender_id<>u
                and t.created_at>=coalesce(p.read_at,'-infinity'::timestamptz)
                and (p.read_at is null or (t.created_at,t.id)>(p.read_at,p.read_id::uuid))
                and t.created_at>coalesce(p.cleared_at,'-infinity'::timestamptz)
                and not exists(select from responses r where r.id=t.id and r.user_id=u and r.hidden))
        )),'[]') from public.chat_members m join public.profiles f on f.id=m.user_id
        left join inbox i on i.uid=u and i.cid=m.chat_id
        left join positions p on p.user_id=u and p.chat_id=m.chat_id
        left join upwave_groups.spaces s on s.id=m.chat_id
        where m.user_id=u);
    end if;
    perform pg_advisory_xact_lock(hashtextextended(u::text,123));
    if not member(c) then raise exception 'access_denied'; end if;
    insert into inbox(uid,cid) values(u,c) on conflict(uid,cid) do nothing;
    select * into strict pref from inbox where uid=u and cid=c for update;
    if p_action='pin' and pref.slot is null and not pref.archived then
        with ordered as (select cid,row_number() over(order by slot) as rank from inbox where uid=u and slot is not null)
        update inbox a set slot=b.rank from ordered b where a.uid=u and a.cid=b.cid and a.slot<>b.rank;
        select count(*)+1 into n from inbox where uid=u and slot is not null;
        if n>5 then raise exception 'pin_limit'; end if;
        update inbox set slot=n where uid=u and cid=c;
    elsif p_action in ('up','down') then
        select slot into adjacent from inbox where uid=u and
            case when p_action='up' then slot<pref.slot else slot>pref.slot end
            order by abs(slot-pref.slot) limit 1;
        if adjacent is null then raise exception 'order_changed'; end if;
        update inbox set slot=case when cid=c then adjacent else pref.slot end
            where uid=u and slot in (pref.slot,adjacent);
    elsif p_action in ('archive','restore','unpin') then
        update inbox set slot=null,archived=case when p_action='unpin' then archived else p_action='archive' end
            where uid=u and cid=c;
    elsif p_action='quiet' and p_value in ('0','60','480','1440','10080','forever') then
        update inbox set quiet_until=case when p_value='forever' then '9999-12-31'::timestamptz
            when p_value<>'0' then now()+make_interval(mins=>p_value::int) end where uid=u and cid=c;
    elsif p_action='filter' and pref.saved then
        update inbox set folder=p_value where uid=u and cid=c;
    elsif p_action='compact' and pref.saved then
        update inbox set compact=p_value::boolean where uid=u and cid=c;
    elsif p_action='unread' then
        update inbox set marked=true where uid=u and cid=c;
    elsif p_action='read' then
        select t.id into mid from public.messages t where t.chat_id=c and t.sender_id<>u and visible(t)
            order by t.created_at desc,t.id desc limit 1;
        if mid is not null then perform public.upwave_chat_action(c,'read',jsonb_build_object('id',mid)); end if;
        update inbox set marked=false where uid=u and cid=c;
    elsif p_action='unmark' then
        update inbox set marked=false where uid=u and cid=c;
    elsif p_action='clear' or (p_action='remove' and not pref.saved and
        exists(select from public.chats where id=c and type='direct')) then
        perform public.upwave_chat_action(c,'clear');
        update inbox set marked=false,removed=p_action='remove',
            slot=case when p_action='clear' then slot end, archived=archived and p_action='clear' where uid=u and cid=c;
    else raise exception 'invalid_action';
    end if;
    if p_action in ('unpin','archive','remove') then
        with ordered as (select cid,row_number() over(order by slot) as rank from inbox where uid=u and slot is not null)
        update inbox a set slot=b.rank from ordered b where a.uid=u and a.cid=b.cid and a.slot<>b.rank;
    end if;
    insert into public.upwave_inbox_events as e(uid) values(u)
        on conflict(uid) do update set revision=e.revision+1;
    return '{}'::jsonb;
end $$;

create function public.upwave_saved(p_kind text,p_query text default '',p_offset int default 0)
returns jsonb language sql stable security definer set search_path='' as $$
    select coalesce(jsonb_agg(row_data),'[]') from (
        select m.id,m.content,m.created_at,e.payload->>'kind' as kind
        from upwave_chat.inbox i join public.messages m on m.chat_id=i.cid
        left join upwave_chat.extras e on e.id=m.id
        where i.uid=auth.uid() and i.saved and upwave_chat.visible(m)
        and strpos(lower(m.content),lower(p_query))>0 and case p_kind
            when 'all' then true
            when 'notes' then e.payload->>'kind' is null and m.content !~* 'https?://'
            when 'media' then e.payload->>'kind' in ('photo','video')
            when 'files' then e.payload->>'kind'='file'
            when 'links' then m.content ~* 'https?://[^[:space:]]+'
            when 'pins' then e.pinned_at is not null
            when 'shared' then e.payload->>'forwarded'='true'
            else false end
        order by m.created_at desc,m.id desc limit 31 offset greatest(0,p_offset)
    ) row_data
$$;
revoke all on function public.upwave_inbox(uuid,text,text),public.upwave_saved(text,text,int) from public,anon;
grant execute on function public.upwave_inbox(uuid,text,text),public.upwave_saved(text,text,int) to authenticated;
commit;