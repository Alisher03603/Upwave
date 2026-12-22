-- Run after the existing chats, chat_members and messages tables are in place.
-- Inherit the existing chat and message key types. Profiles use UUIDs.
begin;
create schema upwave_chat;
revoke all on schema upwave_chat from public, anon, authenticated;

create table upwave_chat.positions as select id as chat_id from public.chats with no data;
alter table upwave_chat.positions
    add foreign key (chat_id) references public.chats(id) on delete cascade,
    add column user_id uuid references public.profiles(id) on delete cascade,
    add column cleared_at timestamptz,
    add column read_at timestamptz,
    add column read_id text,
    add primary key (chat_id, user_id);
create table upwave_chat.blocks (
    actor uuid references public.profiles(id) on delete cascade,
    peer uuid references public.profiles(id) on delete cascade,
    primary key (actor, peer), check (actor <> peer)
);
-- Keep the actual type and FK of messages.id even on installations using bigint.
create table upwave_chat.extras as select id from public.messages with no data;
alter table upwave_chat.extras
    add primary key (id),
    add foreign key (id) references public.messages(id) on delete cascade,
    add column payload jsonb not null default '{}',
    add column pinned_at timestamptz;
create index upwave_media_lookup on upwave_chat.extras ((payload->>'path'));
create index upwave_pins on upwave_chat.extras (pinned_at desc) where pinned_at is not null;
create table upwave_chat.responses as select id from public.messages with no data;
alter table upwave_chat.responses
    add column user_id uuid references public.profiles(id) on delete cascade,
    add primary key (id, user_id),
    add foreign key (id) references public.messages(id) on delete cascade,
    add column reaction text,
    add column choice integer,
    add column hidden boolean not null default false;

create index if not exists upwave_history_order on public.messages (chat_id, created_at desc, id desc);
create index if not exists upwave_member_lookup on public.chat_members (chat_id, user_id);
create index if not exists upwave_message_key on public.messages (chat_id, (id::text));

create function upwave_chat.member(p_chat public.chats.id%type)
returns boolean language sql stable security definer set search_path = '' as $$
    select exists(select 1 from public.chat_members c
        where c.chat_id = p_chat and c.user_id = auth.uid());
$$;

create function upwave_chat.allowed(p_chat public.chats.id%type)
returns boolean language sql stable security definer set search_path = '' as $$
    select upwave_chat.member(p_chat) and not exists (
        select 1 from public.chats c
        join public.chat_members cm on cm.chat_id = c.id
        join upwave_chat.blocks b on (b.actor = auth.uid() and b.peer = cm.user_id)
            or (b.peer = auth.uid() and b.actor = cm.user_id)
        where c.id = p_chat and c.type::text is distinct from 'group'
    );
$$;

create function upwave_chat.visible(m public.messages)
returns boolean language sql stable security definer set search_path = '' as $$
    select upwave_chat.member(m.chat_id)
        and not exists (select 1 from upwave_chat.positions p where p.chat_id = m.chat_id
            and p.user_id = auth.uid() and p.cleared_at >= m.created_at)
        and not exists (select 1 from upwave_chat.responses r where r.id = m.id
            and r.user_id = auth.uid() and r.hidden);
$$;

-- Existing policies may restrict access further. These guards apply to legacy clients too.
-- Preserve access for installations that used table grants without RLS.
do $$
begin
    if not (select relrowsecurity from pg_class where oid = 'public.messages'::regclass) then
        create policy upwave_member_read on public.messages for select to authenticated using (true);
        create policy upwave_member_send on public.messages for insert to authenticated with check (true);
    end if;
end;
$$;
alter table public.messages enable row level security;
create policy upwave_message_read_guard on public.messages as restrictive for select to public
    using (upwave_chat.visible(messages));
create policy upwave_message_write_guard on public.messages as restrictive for insert to public
    with check (sender_id = auth.uid() and upwave_chat.allowed(chat_id));
create policy upwave_message_edit_guard on public.messages as restrictive for update to public using (false);
create policy upwave_message_delete_guard on public.messages as restrictive for delete to public using (false);

-- One notification row per chat. It contains no message content or user data.
create table public.upwave_chat_events as select id as chat_id from public.chats with no data;
alter table public.upwave_chat_events
    add primary key (chat_id),
    add foreign key (chat_id) references public.chats(id) on delete cascade,
    add column revision bigint not null default 1,
    add column kind text not null;
alter table public.upwave_chat_events enable row level security;
revoke all on public.upwave_chat_events from public, anon, authenticated;
grant select on public.upwave_chat_events to authenticated;
create policy upwave_event_read on public.upwave_chat_events for select to authenticated
    using (upwave_chat.member(chat_id));
do $$
begin
    if exists (select 1 from pg_publication where pubname = 'supabase_realtime' and not puballtables) then
        alter publication supabase_realtime add table public.upwave_chat_events;
    end if;
end;
$$;

-- Files stay private and are visible only through a message the caller can see.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('upwave-chat','upwave-chat',false,26214400,
    array['image/jpeg','image/png','image/webp','video/mp4','video/webm','video/quicktime']);

create function upwave_chat.file_access(path text, operation text)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare
    target public.chats.id%type;
begin
    if auth.uid() is null then return false; end if;
    if operation = 'read' then
        return exists (select 1 from upwave_chat.extras e join public.messages m using (id)
            where e.payload->>'path' = path and upwave_chat.visible(m));
    end if;
    if split_part(path, '/', 1) <> auth.uid()::text then return false; end if;
    if operation = 'remove' then
        return not exists(select 1 from upwave_chat.extras e where e.payload->>'path' = path);
    end if;
    target := split_part(path,'/',2);
    return upwave_chat.allowed(target);
exception when invalid_text_representation then return false;
end;
$$;
create policy upwave_files_insert on storage.objects for insert to authenticated
    with check (bucket_id = 'upwave-chat' and upwave_chat.file_access(name,'add'));
create policy upwave_files_read on storage.objects for select to authenticated
    using (bucket_id = 'upwave-chat' and (upwave_chat.file_access(name,'read') or upwave_chat.file_access(name,'remove')));
create policy upwave_files_remove on storage.objects for delete to authenticated
    using (bucket_id = 'upwave-chat' and upwave_chat.file_access(name,'remove'));
create policy upwave_chat_files_read_guard on storage.objects as restrictive for select to public
    using (bucket_id <> 'upwave-chat' or upwave_chat.file_access(name,'read') or upwave_chat.file_access(name,'remove'));
create policy upwave_chat_files_insert_guard on storage.objects as restrictive for insert to public
    with check (bucket_id <> 'upwave-chat' or upwave_chat.file_access(name,'add'));
create policy upwave_chat_files_remove_guard on storage.objects as restrictive for delete to public
    using (bucket_id <> 'upwave-chat' or upwave_chat.file_access(name,'remove'));
create policy upwave_chat_files_no_replace on storage.objects as restrictive for update to public
    using (bucket_id <> 'upwave-chat') with check (bucket_id <> 'upwave-chat');


create function public.upwave_chat_snapshot(p_chat public.chats.id%type, p_ids text[] default '{}')
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
    me uuid := auth.uid();
    items jsonb;
    pins jsonb;
begin
    if not upwave_chat.member(p_chat) then raise exception 'access_denied'; end if;
    select jsonb_object_agg(m.id::text, coalesce(e.payload, '{}') || jsonb_build_object(
        'pinned', e.pinned_at is not null,
        'mine', self.reaction, 'choice', self.choice,
        'reactions', (select jsonb_object_agg(reaction, n) from (
            select reaction, count(*) n from upwave_chat.responses r
            where r.id = m.id and reaction is not null group by reaction
        ) counts),
        'votes', (select jsonb_object_agg(choice, n) from (
            select choice, count(*) n from upwave_chat.responses r
            where r.id = m.id and choice is not null group by choice
        ) counts),
        'read', m.sender_id = me and exists (
            select 1 from upwave_chat.positions p where p.chat_id = p_chat and p.user_id <> me
            and (p.read_at, length(p.read_id), p.read_id) >= (m.created_at, length(m.id::text), m.id::text)
        )
    )) into items from public.messages m
        left join upwave_chat.extras e on e.id = m.id
        left join upwave_chat.responses self on self.id = m.id and self.user_id = me
        where m.chat_id = p_chat and m.id::text = any(p_ids) and upwave_chat.visible(m);

    select jsonb_agg(jsonb_build_object('id', x.id::text, 'text', left(x.content, 160))
        order by x.pinned_at desc) into pins from (
        select m.id, m.content, e.pinned_at from upwave_chat.extras e
            join public.messages m using (id)
            where m.chat_id = p_chat and e.pinned_at is not null and upwave_chat.visible(m)
            order by e.pinned_at desc
    ) x;
    return jsonb_build_object('items', coalesce(items, '{}'), 'pins', coalesce(pins, '[]'),
        'canSend', upwave_chat.allowed(p_chat),
        'blocked', exists (select 1 from upwave_chat.blocks b join public.chat_members c on b.peer = c.user_id
            join public.chats t on t.id = c.chat_id where t.id = p_chat and t.type::text <> 'group' and b.actor = me));
end;
$$;

create function public.upwave_chat_action(p_chat public.chats.id%type, p_action text, p_args jsonb default '{}')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
    me uuid := auth.uid();
    peer_id uuid;
    dest public.chats.id%type := p_chat;
    msg public.messages%rowtype;
    body text := btrim(coalesce(p_args->>'text',''));
    extra jsonb := '{}';
    result jsonb := '{}';
    opts jsonb := p_args->'options';
    file_path text := p_args->>'path';
    emoji text := p_args->>'reaction';
    answer integer;
    event_kind text := 'state';
begin
    if not upwave_chat.member(p_chat) then raise exception 'access_denied'; end if;
    if p_action in ('block','unblock') then
        select cm.user_id into strict peer_id from public.chats c join public.chat_members cm on cm.chat_id = c.id
            where c.id = p_chat and c.type::text <> 'group' and cm.user_id <> me;
        if p_action = 'block' then
            insert into upwave_chat.blocks values (me, peer_id) on conflict do nothing;
        else
            delete from upwave_chat.blocks where actor = me and peer = peer_id;
        end if;
    elsif p_action = 'clear' then
        insert into upwave_chat.positions(chat_id,user_id,cleared_at) values (p_chat,me,clock_timestamp())
            on conflict (chat_id,user_id) do update set cleared_at = excluded.cleared_at;
        event_kind := 'history';
    else
        if p_action not in ('read','hide','delete','forward') and not upwave_chat.allowed(p_chat) then
            raise exception 'chat_blocked';
        end if;
        if p_action = 'poll' then
            if length(body) not between 1 and 200 or jsonb_typeof(opts) is distinct from 'array'
                or jsonb_array_length(opts) not between 2 and 6
                or exists (select 1 from jsonb_array_elements(opts) v where jsonb_typeof(v) <> 'string'
                    or length(btrim(v #>> '{}')) not between 1 and 80)
                or (select count(distinct lower(btrim(v))) from jsonb_array_elements_text(opts) v)
                    <> jsonb_array_length(opts)
                then raise exception 'invalid_poll'; end if;
            extra := jsonb_build_object('kind','poll','options',opts);
        elsif p_action = 'media' then
            if coalesce(p_args->>'kind','') not in ('photo','video') or length(body) > 1000
                or split_part(file_path,'/',1) <> me::text or split_part(file_path,'/',2) <> p_chat::text
                or not exists (select 1 from storage.objects o where o.bucket_id = 'upwave-chat' and o.name = file_path)
                then raise exception 'invalid_media'; end if;
            extra := jsonb_build_object('kind',p_args->>'kind','path',file_path);
            if body = '' then body := case when p_args->>'kind' = 'photo' then 'Фото' else 'Видео' end; end if;
        else
            select * into msg from public.messages m where m.chat_id = p_chat
                and m.id::text = p_args->>'id' for update;
            if not found or not upwave_chat.visible(msg) then raise exception 'message_unavailable'; end if;
            if p_action = 'read' then
                if msg.sender_id = me then return result; end if;
                insert into upwave_chat.positions as p (chat_id,user_id,read_at,read_id)
                    values (p_chat,me,msg.created_at,msg.id::text) on conflict (chat_id,user_id)
                    do update set read_at = excluded.read_at, read_id = excluded.read_id
                    where p.read_at is null or (p.read_at,length(p.read_id),p.read_id)
                        < (excluded.read_at,length(excluded.read_id),excluded.read_id);
                if not found then return result; end if;
            elsif p_action = 'hide' then
                insert into upwave_chat.responses(id,user_id,hidden) values (msg.id,me,true)
                    on conflict (id,user_id) do update set hidden = true;
                event_kind := 'history';
            elsif p_action = 'delete' then
                if msg.sender_id is distinct from me then raise exception 'access_denied'; end if;
                select payload->>'path' into file_path from upwave_chat.extras where id = msg.id;
                delete from public.messages where id = msg.id;
                result := jsonb_build_object('path',file_path);
                event_kind := 'history';
            elsif p_action = 'react' then
                if coalesce(emoji,'') not in ('👍','❤️','😂','🔥','😮','😢') then raise exception 'invalid_reaction'; end if;
                insert into upwave_chat.responses as r (id,user_id,reaction) values (msg.id,me,emoji)
                    on conflict (id,user_id) do update set reaction =
                        case when r.reaction = excluded.reaction then null else excluded.reaction end;
            elsif p_action = 'vote' then
                answer := (p_args->>'choice')::integer;
                if not exists (select 1 from upwave_chat.extras where id = msg.id and payload->>'kind' = 'poll'
                    and answer >= 0 and answer < jsonb_array_length(payload->'options'))
                    then raise exception 'invalid_vote'; end if;
                insert into upwave_chat.responses(id,user_id,choice) values (msg.id,me,answer)
                    on conflict (id,user_id) do update set choice = excluded.choice;
            elsif p_action in ('pin','unpin') then
                insert into upwave_chat.extras(id,pinned_at)
                    values (msg.id,case when p_action = 'pin' then clock_timestamp() end)
                    on conflict (id) do update set pinned_at = excluded.pinned_at;
            elsif p_action = 'forward' then
                dest := p_args->>'to';
                if dest = p_chat or not upwave_chat.allowed(dest) then raise exception 'target_unavailable'; end if;
                body := msg.content;
                select payload into extra from upwave_chat.extras where id = msg.id;
                extra := coalesce(extra,'{}') || '{"forwarded":true}';
            else
                raise exception 'invalid_action';
            end if;
        end if;
        if p_action in ('poll','media','forward') then
            insert into public.messages(chat_id,sender_id,content) values (dest,me,body) returning * into msg;
            insert into upwave_chat.extras(id,payload) values (msg.id,extra);
            result := jsonb_build_object('message',jsonb_build_object('id',msg.id::text,
                'chat_id',dest,'sender_id',me,'content',body,'created_at',msg.created_at));
        end if;
    end if;
    insert into public.upwave_chat_events as e(chat_id, kind) values (dest, event_kind)
        on conflict (chat_id) do update set revision = e.revision + 1, kind = excluded.kind;
    return result;
end;
$$;
revoke all on function public.upwave_chat_action(public.chats.id%type,text,jsonb), public.upwave_chat_snapshot(public.chats.id%type,text[]) from public, anon;
grant execute on function public.upwave_chat_action(public.chats.id%type,text,jsonb), public.upwave_chat_snapshot(public.chats.id%type,text[]) to authenticated;
commit;
