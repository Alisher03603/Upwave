-- Upgrade the UUID schema after 20261222000200_chat_tools.
begin;
create schema upwave_groups;
revoke all on schema upwave_groups from public, anon, authenticated;
set local lock_timeout = '4s';
set local search_path = upwave_groups, pg_catalog;

create table spaces (
    id uuid primary key references public.chats on delete cascade,
    owner_id uuid not null,
    foreign key (id,owner_id) references public.chat_members(chat_id,user_id) deferrable initially deferred,
    forwarding boolean not null default true,
    rules text not null default '' check(length(rules)<=3000),
    accent text not null default 'apricot' check(accent in ('apricot','iris','mint','sky','lagoon')),
    access text not null default 'approval' check(access in ('approval','link','closed')),
    rights jsonb not null default '{
      "admin":["send","media","poll","pin","invite","review","moderate","edit","log"],
      "moderator":["send","media","poll","pin","review","moderate"],
      "member":["send","media","poll"]
    }',
    avatar text check(length(avatar)<=90000 and avatar like 'data:image/webp;base64,UklGR%'),
    cover text check(length(cover)<=420000 and cover like 'data:image/webp;base64,UklGR%'),
    revision bigint not null default 1
);
create table people (
    gid uuid references spaces on delete cascade, uid uuid,
    primary key(gid,uid),
    foreign key(gid,uid) references public.chat_members(chat_id,user_id) on delete cascade,
    role text not null default 'member' check(role in ('admin','moderator','member')),
    muted_until timestamptz,
    denied text[] not null default '{}',
    alerts text not null default 'all' check(alerts in ('all','mentions','silent'))
);
create index people_lookup on people(uid,gid);
create table tickets (
    id uuid primary key default gen_random_uuid(),
    gid uuid not null references spaces on delete cascade,
    digest bytea not null unique, issuer uuid not null,
    expires timestamptz not null, remaining int not null check(remaining between 0 and 100)
);
create index on tickets(gid);
create table requests (
    gid uuid references spaces on delete cascade, uid uuid references public.profiles on delete cascade,
    sent timestamptz not null default now(), primary key(gid,uid)
);
create table bans (
    gid uuid references spaces on delete cascade, uid uuid references public.profiles on delete cascade,
    since timestamptz not null default now(), primary key(gid,uid)
);
create table journal (
    seq bigint generated always as identity primary key,
    gid uuid not null references spaces on delete cascade, actor uuid, subject uuid,
    event text not null, detail text, at_time timestamptz not null default now()
);
create index on journal(gid,seq desc);

do $$
declare t text;
begin
    foreach t in array array['spaces','people','tickets','requests','bans','journal'] loop
        execute format('alter table upwave_groups.%I enable row level security',t);
    end loop;
end $$;
revoke all on all tables in schema upwave_groups from public, anon, authenticated;

-- Do not silently grant ownership to an arbitrary member of a legacy group.
insert into spaces(id,owner_id)
select c.id, (select m.user_id from public.chat_members m join public.profiles p on p.id=m.user_id
              where m.chat_id=c.id and p.role='owner')
from public.chats c where c.type='group';
insert into people(gid,uid)
select m.chat_id,m.user_id from public.chat_members m join spaces s on s.id=m.chat_id;

-- Two members in a group must never be mistaken for a private conversation.
create or replace function public.create_direct_chat(target_user_id uuid)
returns uuid language plpgsql security definer set search_path='' as $$
declare me uuid := auth.uid(); cid uuid;
begin
    if me is null or target_user_id=me or not exists(select from public.profiles where id=target_user_id)
        then raise exception 'invalid_user'; end if;
    perform pg_advisory_xact_lock(hashtextextended(least(me,target_user_id)::text||':'||greatest(me,target_user_id)::text,0));
    select c.id into cid from public.chats c
    join public.chat_members a on a.chat_id=c.id and a.user_id=me
    join public.chat_members b on b.chat_id=c.id and b.user_id=target_user_id
    where c.type='direct' and (select count(*) from public.chat_members m where m.chat_id=c.id)=2 limit 1;
    if cid is null then
        insert into public.chats(type) values('direct') returning id into cid;
        insert into public.chat_members(chat_id,user_id) values(cid,me),(cid,target_user_id);
    end if;
    return cid;
end $$;

-- Only the RPCs can modify membership or group metadata, even under new permissive policies.
alter table public.chats enable row level security;
alter table public.chat_members enable row level security;
revoke insert,update,delete,truncate on public.chats,public.chat_members from public,anon,authenticated;
create policy group_members_only on public.chats as restrictive for select
    using (type <> 'group' or upwave_chat.member(id));
create policy group_roster_guard on public.chat_members as restrictive for select
    using (upwave_chat.member(chat_id));

create function capabilities(g uuid) returns text[]
language sql stable security definer set search_path=pg_catalog,upwave_groups,pg_temp as $$
    select case when s.owner_id=p.uid then array['send','media','poll','pin','edit','invite','review','moderate','log','govern']
        else array(select v from jsonb_array_elements_text(s.rights->p.role) v
            where not v=any(p.denied) and (p.muted_until is null or p.muted_until<=now()
                or v not in ('send','pin','media','poll'))) end
    from people p join spaces s on s.id=p.gid where gid=g and uid=auth.uid()
$$;

create function permitted(g uuid, right_name text) returns boolean
language sql stable security definer set search_path=pg_catalog,upwave_groups,pg_temp as $$
    select coalesce(right_name=any(capabilities(g)),false)
$$;

create or replace function upwave_chat.allowed(p_chat uuid)
returns boolean language sql stable security definer set search_path='' as $$
    select upwave_chat.member(p_chat) and case
        when exists(select from public.chats where id=p_chat and type='group')
        then upwave_groups.permitted(p_chat,'send')
        else not exists (select from public.chat_members m join upwave_chat.blocks b
            on (b.actor=auth.uid() and b.peer=m.user_id) or (b.peer=auth.uid() and b.actor=m.user_id)
            where m.chat_id=p_chat) end
$$;

-- Keep the original implementation private. The wrapper also covers forwarded media and polls.
alter function public.upwave_chat_action(uuid,text,jsonb) set schema upwave_chat;
revoke all on function upwave_chat.upwave_chat_action(uuid,text,jsonb) from public,authenticated,anon;
update storage.buckets set allowed_mime_types=array(
    select distinct unnest(allowed_mime_types || array['application/pdf','text/plain','application/zip','application/x-zip-compressed'])
) where id='upwave-chat';

create function public.upwave_chat_action(p_chat uuid,p_action text,p_args jsonb default '{}')
returns jsonb language plpgsql security definer set search_path=pg_catalog,upwave_groups,pg_temp as $$
declare
    me uuid:=auth.uid(); dest uuid:=p_chat; needed text; kind text; path text;
    doc public.messages%rowtype; title text; res jsonb;
begin
    if me is null or not upwave_chat.member(p_chat) then raise exception 'access_denied'; end if;
    if p_action='forward' then
        if exists(select from spaces where id=p_chat and not forwarding) then raise exception 'forward_disabled'; end if;
        dest:=(p_args->>'to')::uuid;
        select e.payload->>'kind' into kind from public.messages m join upwave_chat.extras e using(id)
            where m.chat_id=p_chat and m.id=(p_args->>'id')::uuid and upwave_chat.visible(m);
        needed:=case when kind='poll' then 'poll' when kind is not null then 'media' end;
    elsif p_action in ('pin','unpin') then needed:='pin';
    elsif p_action in ('media','file') then needed:='media';
    elsif p_action='poll' then needed:='poll';
    end if;
    if needed is not null and exists(select from spaces where id=dest) and not permitted(dest,needed)
        then raise exception 'access_denied'; end if;
    if p_action='file' then
        path:=p_args->>'path';
        title:=btrim(p_args->>'name');
        if not upwave_chat.allowed(p_chat) or coalesce(length(title),0) not between 1 and 180
            or title !~* '\.(txt|pdf|zip)$' or title ~ '[/\\[:cntrl:]]'
            or split_part(path,'/',1)<>me::text or split_part(path,'/',2)<>p_chat::text
            or not exists(select from storage.objects o where o.bucket_id='upwave-chat' and o.name=path
                and o.metadata->>'mimetype' in ('application/pdf','text/plain','application/zip','application/x-zip-compressed'))
            then raise exception 'invalid_media'; end if;
        insert into public.messages(chat_id,sender_id,content) values(p_chat,me,title) returning * into doc;
        insert into upwave_chat.extras(id,payload) values(doc.id,jsonb_build_object('kind','file','path',path,'name',title));
        return jsonb_build_object('message',to_jsonb(doc));
    end if;
    res:=upwave_chat.upwave_chat_action(p_chat,p_action,p_args);
    if p_action in ('pin','unpin') and exists(select from spaces where id=p_chat) then
        insert into journal(gid,actor,event) values(p_chat,me,p_action);
    end if;
    return res;
end $$;
create function public.upwave_group_action(p_chat uuid,p_action text,p_args jsonb default '{}')
returns jsonb language plpgsql security definer set search_path=pg_catalog,upwave_groups,pg_temp as $$
declare
    me uuid:=auth.uid(); g uuid:=p_chat; u uuid:=(p_args->>'user')::uuid;
    s spaces%rowtype; mine people%rowtype; other people%rowtype;
    token uuid; ticket tickets%rowtype; title text:=btrim(p_args->>'name');
    result jsonb:='{}'; note text; hours int; r text; matrix jsonb;
    limits text[]; current_name text; removed uuid;
begin
    if me is null or p_action is null then raise exception 'access_denied'; end if;
    if p_action='create' then
        if coalesce(length(title),0) not between 2 and 80 then raise exception 'invalid_name'; end if;
        insert into public.chats(type,name) values('group',title) returning id into g;
        insert into public.chat_members(chat_id,user_id) values(g,me);
        insert into spaces(id,owner_id) values(g,me);
        insert into people(gid,uid) values(g,me);
    elsif p_action='join' then
        token:=(p_args->>'token')::uuid;
        select gid into g from tickets where digest=sha256(uuid_send(token));
        if not found then raise exception 'invalid_ticket'; end if;
    end if;
    select * into s from spaces where id=g for update;
    if not found then raise exception 'unavailable'; end if;
    select * into mine from people where gid=g and uid=me;
    if p_action='join' then
        select * into ticket from tickets where digest=sha256(uuid_send(token)) and gid=g and expires>now() and remaining>0;
        if not found or s.access='closed' or exists(select from bans where gid=g and uid=me)
            then raise exception 'invalid_ticket'; end if;
        if mine.uid is not null then return jsonb_build_object('id',g); end if;
        if exists(select from requests where gid=g and uid=me) then raise exception 'already_sent'; end if;
        if not exists(select from public.profiles where id=me) then raise exception 'access_denied'; end if;
        if s.access='approval' then
            insert into requests(gid,uid) values(g,me);
            result:='{"pending":true}';
        else
            insert into public.chat_members(chat_id,user_id) values(g,me);
            insert into people(gid,uid) values(g,me);
        end if;
        update tickets set remaining=remaining-1 where id=ticket.id;
    elsif mine.uid is null then raise exception 'access_denied';
    elsif p_action='create' then null;
    elsif p_action='notify' then
        update people set alerts=p_args->>'alerts' where gid=g and uid=me;
        return '{}'::jsonb;
    elsif p_action='edit' and permitted(g,'edit') then
        if coalesce(length(title),0) not between 2 and 80 or length(p_args->>'description')>700
            then raise exception 'invalid_name'; end if;
        update public.chats set name=title,description=coalesce(p_args->>'description','') where id=g;
        update spaces set accent=p_args->>'accent',rules=coalesce(p_args->>'rules',''),
            avatar=case when p_args?'avatar' then p_args->>'avatar' else avatar end,
            cover=case when p_args?'cover' then p_args->>'cover' else cover end where id=g;
        note:=title;
    elsif p_action='access' and s.owner_id=me then
        matrix:=p_args->'rights';
        foreach r in array array['admin','moderator','member'] loop
            if jsonb_typeof(matrix->r) is distinct from 'array' or jsonb_array_length(matrix->r)>9 or exists(
                select from jsonb_array_elements_text(matrix->r) v where v is null or v not in
                ('send','media','poll','pin','edit','invite','review','moderate','log')
                or (r='member' and v in ('edit','review','moderate','log'))
            ) then raise exception 'invalid_rights'; end if;
        end loop;
        note:=p_args->>'access';
        update spaces set access=note,forwarding=coalesce((p_args->>'forwarding')::boolean,s.forwarding),rights=jsonb_build_object('member',matrix->'member','admin',matrix->'admin',
            'moderator',matrix->'moderator') where id=g;
        delete from tickets t using people p where t.gid=g and p.gid=g and p.uid=t.issuer
            and (note='closed' or (p.uid<>s.owner_id and not (matrix->p.role ? 'invite')));
    elsif p_action='ticket' and permitted(g,'invite') and s.access<>'closed' then
        token:=gen_random_uuid();
        hours:=(p_args->>'hours')::int;
        if hours is null or hours not in (1,24,168) then raise exception 'invalid_duration'; end if;
        if coalesce((p_args->>'uses')::int,0) not between 1 and 100 then raise exception 'invalid_ticket'; end if;
        insert into tickets(gid,issuer,digest,remaining,expires) values(g,me,sha256(uuid_send(token)),
            (p_args->>'uses')::int,now()+make_interval(hours=>hours));
        result:=jsonb_build_object('token',token);
    elsif p_action='revoke' and permitted(g,'invite') then
        delete from tickets where gid=g and id=(p_args->>'id')::uuid and (issuer=me or permitted(g,'review'));
        if not found then raise exception 'unavailable'; end if;
    elsif p_action in ('approve','reject') and permitted(g,'review') then
        delete from requests where gid=g and uid=u;
        if not found then raise exception 'unavailable'; end if;
        if p_action='approve' then
            if s.access='closed' or exists(select from bans where gid=g and uid=u) then raise exception 'closed'; end if;
            insert into public.chat_members(chat_id,user_id) values(g,u);
            insert into people(gid,uid) values(g,u);
        end if;
    elsif p_action='unban' and permitted(g,'moderate') then
        delete from bans where gid=g and uid=u;
        if not found then raise exception 'unavailable'; end if;
    elsif p_action='leave' and me<>s.owner_id then
        delete from tickets where gid=g and issuer=me;
        delete from public.chat_members where chat_id=g and user_id=me;
    elsif p_action='delete' and me=s.owner_id then
        select name into current_name from public.chats where id=g;
        if p_args->>'confirm' is distinct from current_name or current_name is null then raise exception 'wrong_name'; end if;
        delete from public.chats where id=g;
        return '{}'::jsonb;
    else
        if p_action='remove_message' then
            select sender_id into u from public.messages m where m.chat_id=g and m.id=(p_args->>'id')::uuid
                and upwave_chat.visible(m);
        end if;
        select * into other from people where gid=g and uid=u;
        if not found or u in (me,s.owner_id) then raise exception 'access_denied'; end if;
        if p_action='transfer' and me=s.owner_id then
            update spaces set owner_id=u where id=g;
            update people set role=case when uid=me then 'admin' else 'member' end,
                muted_until=null,denied='{}' where gid=g and uid in (me,u);
        elsif p_action='role' and me=s.owner_id then
            note:=p_args->>'role';
            update people set role=note where gid=g and uid=u;
            if not (s.rights->note ? 'invite') then delete from tickets where gid=g and issuer=u; end if;
        elsif permitted(g,'moderate') and (me=s.owner_id or
            (mine.role='admin' and other.role<>'admin') or (mine.role='moderator' and other.role='member')) then
            if p_action in ('kick','ban') then
                if p_action='ban' then insert into bans(gid,uid) values(g,u); end if;
                delete from tickets where gid=g and issuer=u;
                delete from public.chat_members where chat_id=g and user_id=u;
            elsif p_action='mute' then
                hours:=(p_args->>'hours')::int;
                if hours is null or hours not in (0,1,24,168) then raise exception 'invalid_duration'; end if;
                update people set muted_until=case when hours>0 then now()+make_interval(hours=>hours) end where gid=g and uid=u;
                note:=hours::text;
            elsif p_action='restrict' then
                limits:=array(select jsonb_array_elements_text(p_args->'deny'));
                if not limits <@ array['send','media','poll','pin','invite'] then raise exception 'invalid_rights'; end if;
                update people set denied=limits where gid=g and uid=u;
                if 'invite'=any(limits) then delete from tickets where gid=g and issuer=u; end if;
                note:=array_to_string(limits,',');
            elsif p_action='remove_message' then
                delete from public.messages where chat_id=g and id=(p_args->>'id')::uuid returning id into removed;
                if removed is null then raise exception 'unavailable'; end if;
            else raise exception 'access_denied';
            end if;
        else raise exception 'access_denied';
        end if;
    end if;

    insert into journal(gid,actor,subject,event,detail)
        values(g,me,case when p_action in ('approve','reject','unban','kick','ban','mute','restrict','transfer','role','remove_message') then u end,
            case when result?'pending' then 'request' else p_action end,note);
    update spaces set revision=revision+1 where id=g;
    insert into public.upwave_chat_events as e(chat_id,kind) values(g,case when removed is null then 'group' else 'history' end)
        on conflict(chat_id) do update set revision=e.revision+1,kind=excluded.kind;
    return result||jsonb_build_object('id',g);
end $$;

-- Per-user directory for sidebar and access revocation. Send thumbnails only on change.
create function public.upwave_group_index(p_known jsonb default '{}') returns jsonb
language sql stable security definer set search_path=pg_catalog,upwave_groups,pg_temp as $$
    select coalesce(jsonb_agg(jsonb_build_object('id',s.id,'revision',s.revision,'name',c.name,'accent',s.accent,
        'alerts',p.alerts,'forwarding',s.forwarding,'rights',capabilities(s.id),'muted',p.muted_until,
        'count',(select count(*) from people where gid=s.id),
        'requests',case when permitted(s.id,'review') then (select count(*) from requests where gid=s.id) else 0 end)
        ||case when p_known->>s.id::text=s.revision::text then '{}'::jsonb else jsonb_build_object('avatar',s.avatar) end),'[]')
    from spaces s join people p on p.gid=s.id join public.chats c on c.id=s.id where p.uid=auth.uid()
$$;

create function public.upwave_group_space(p_chat uuid) returns jsonb
language plpgsql stable security definer set search_path=pg_catalog,upwave_groups,pg_temp as $$
declare g uuid:=p_chat; caps text[]:=capabilities(g); staff boolean;
begin
    if caps is null then raise exception 'access_denied'; end if;
    staff:='moderate'=any(caps);
    return (select jsonb_build_object('id',g,'owner',s.owner_id,'name',c.name,'description',c.description,
        'avatar',s.avatar,'cover',s.cover,'accent',s.accent,'rules',s.rules,'access',s.access,'forwarding',s.forwarding,'rights',caps,
        'matrix',case when 'govern'=any(caps) then s.rights end,
        'members',(select jsonb_agg(jsonb_build_object('id',p.uid,'name',coalesce(nullif(f.display_name,''),f.username),
            'username',f.username,'avatar',f.avatar_url,'role',case when p.uid=s.owner_id then 'owner' else p.role end,
            'since',m.joined_at,'until',case when staff or p.uid=auth.uid() then p.muted_until end,
            'deny',case when staff or p.uid=auth.uid() then p.denied end,
            'alerts',case when p.uid=auth.uid() then p.alerts end)
            order by (p.uid=s.owner_id) desc,p.role,lower(f.display_name))
            from people p join public.profiles f on f.id=p.uid join public.chat_members m on m.chat_id=g and m.user_id=p.uid where p.gid=g),
        'tickets',case when 'invite'=any(caps) then (select jsonb_agg(jsonb_build_object('id',id,'expires',expires,'left',remaining)
            order by expires) from tickets where gid=g and (issuer=auth.uid() or 'review'=any(caps)) and expires>now() and remaining>0) end,
        'requests',case when 'review'=any(caps) then (select jsonb_agg(jsonb_build_object('id',q.uid,'name',f.display_name,'username',f.username,
            'sent',q.sent) order by q.sent) from requests q join public.profiles f on f.id=q.uid where q.gid=g) end,
        'bans',case when staff then (select jsonb_agg(jsonb_build_object('id',b.uid,'name',f.display_name,'username',f.username,
            'since',b.since) order by since desc) from bans b join public.profiles f on f.id=b.uid where b.gid=g) end)
        from spaces s join public.chats c on c.id=s.id where s.id=g);
end $$;
create function public.upwave_group_feed(p_chat uuid,p_kind text,p_offset int default 0,p_query text default '')
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,upwave_groups,pg_temp as $$
declare g uuid:=p_chat; rows_json jsonb; start_day date:=current_date-6;
begin
    if capabilities(g) is null then raise exception 'access_denied'; end if;
    if p_kind='journal' then
        if not permitted(g,'log') then raise exception 'access_denied'; end if;
        select jsonb_agg(x) into rows_json from (
            select j.seq,j.event,j.detail,j.at_time as created,coalesce(a.display_name,a.username) as author,
                coalesce(b.display_name,b.username) as subject
            from journal j left join public.profiles a on a.id=j.actor left join public.profiles b on b.id=j.subject
            where j.gid=g order by j.seq desc limit 31 offset p_offset
        ) x;
    elsif p_kind='pulse' then
        return jsonb_build_object('days',(
            select jsonb_agg(jsonb_build_object('day',start_day+i,'total',coalesce(n,0),'authors',coalesce(k,0)) order by i)
            from generate_series(0,6) i left join (
                select m.created_at::date as d,count(*) n,count(distinct m.sender_id) k
                from public.messages m where m.chat_id=g and m.created_at>=start_day and upwave_chat.visible(m) group by 1
            ) a on a.d=start_day+i),
            'events',(select jsonb_agg(x) from (select event,at_time as created from journal where gid=g
                and event in ('join','approve','edit','transfer','pin','create','access') order by seq desc limit 4) x));
    else
        select jsonb_agg(x) into rows_json from (
            select m.id,m.created_at as created,m.content as text,coalesce(f.display_name,f.username) as author,
                e.payload->>'kind' as kind,e.payload->>'path' as path,e.payload->>'name' as filename,
                e.pinned_at is not null as pinned,
                (select count(*) from upwave_chat.responses r where r.id=m.id and r.choice is not null) as votes,
                (select count(*) from upwave_chat.responses r where r.id=m.id and r.reaction is not null) as reactions
            from public.messages m left join upwave_chat.extras e using(id)
            join public.profiles f on f.id=m.sender_id
            where m.chat_id=g and upwave_chat.visible(m) and (p_kind='day' or strpos(lower(m.content),lower(p_query))>0)
            and case p_kind
              when 'media' then e.payload->>'kind' in ('photo','video')
              when 'files' then e.payload->>'kind'='file'
              when 'links' then m.content ~* 'https?://[^[:space:]]+'
              when 'polls' then e.payload->>'kind'='poll'
              when 'pins' then e.pinned_at is not null
              when 'discussed' then m.created_at>=start_day and exists(select from upwave_chat.responses r where r.id=m.id and r.reaction is not null)
              when 'day' then m.created_at::date::text=p_query
              else false end
            order by case when p_kind='discussed' then (select count(*) from upwave_chat.responses r where r.id=m.id and r.reaction is not null) end desc,
                case when p_kind='pins' then e.pinned_at end desc,m.created_at desc,m.id desc limit 31 offset p_offset
        ) x;
    end if;
    return coalesce(rows_json,'[]');
end $$;

revoke all on all functions in schema upwave_groups from public,anon,authenticated;
revoke all on function public.upwave_group_action(uuid,text,jsonb),public.upwave_group_index(jsonb),
    public.upwave_group_space(uuid),public.upwave_group_feed(uuid,text,int,text),public.upwave_chat_action(uuid,text,jsonb) from public,anon;
grant execute on function public.upwave_group_action(uuid,text,jsonb),public.upwave_group_index(jsonb),
    public.upwave_group_space(uuid),public.upwave_group_feed(uuid,text,int,text),public.upwave_chat_action(uuid,text,jsonb) to authenticated;
notify pgrst,'reload schema';
commit;
