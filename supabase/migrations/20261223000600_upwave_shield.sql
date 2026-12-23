-- Upwave Shield. Apply after the chat, groups and inbox migrations.
-- This migration is additive. It does not delete messages or files.
begin;
set local lock_timeout = '5s';

create schema if not exists upwave_shield;
revoke all on schema upwave_shield from public, anon, authenticated;

create table if not exists upwave_shield.settings (
    id boolean primary key default true check (id),
    enabled boolean not null default true,
    message_window_seconds integer not null default 60 check (message_window_seconds between 10 and 3600),
    message_limit integer not null default 12 check (message_limit between 3 and 100),
    duplicate_window_seconds integer not null default 600 check (duplicate_window_seconds between 60 and 86400),
    duplicate_limit integer not null default 2 check (duplicate_limit between 1 and 10),
    search_window_seconds integer not null default 60 check (search_window_seconds between 10 and 3600),
    search_limit integer not null default 30 check (search_limit between 5 and 200),
    group_window_seconds integer not null default 86400 check (group_window_seconds between 3600 and 604800),
    group_limit integer not null default 3 check (group_limit between 1 and 20),
    upload_window_seconds integer not null default 3600 check (upload_window_seconds between 60 and 86400),
    upload_limit integer not null default 30 check (upload_limit between 3 and 300),
    db_limit_bytes bigint not null default 524288000,
    storage_limit_bytes bigint not null default 1073741824,
    updated_at timestamptz not null default now(),
    updated_by uuid references public.profiles(id)
);
insert into upwave_shield.settings default values on conflict (id) do nothing;

create table if not exists upwave_shield.events (
    id bigint generated always as identity primary key,
    created_at timestamptz not null default now(),
    user_id uuid references public.profiles(id) on delete set null,
    kind text not null check (kind in ('message_rate','duplicate','search_rate','group_rate','upload_rate','suspicious')),
    chat_id uuid,
    fingerprint text,
    details jsonb not null default '{}'
);
create index if not exists shield_events_user_time on upwave_shield.events(user_id, created_at desc);
create index if not exists shield_events_kind_time on upwave_shield.events(kind, created_at desc);

create table if not exists upwave_shield.restrictions (
    user_id uuid primary key references public.profiles(id) on delete cascade,
    strikes integer not null default 0,
    blocked_until timestamptz,
    last_reason text,
    updated_at timestamptz not null default now()
);
create index if not exists shield_restrictions_active on upwave_shield.restrictions(blocked_until)
    where blocked_until is not null;

create function upwave_shield.is_owner() returns boolean
language sql stable security definer set search_path = '' as $$
    select exists(select 1 from public.profiles where id=auth.uid() and role='owner')
$$;

create function upwave_shield.config() returns jsonb
language sql stable security definer set search_path = upwave_shield,pg_catalog as $$
    select to_jsonb(s) - 'updated_by' from upwave_shield.settings s where id
$$;

create function upwave_shield.enforce(p_kind text, p_chat uuid default null, p_fingerprint text default null)
returns void language plpgsql security definer set search_path = 'upwave_shield,public,pg_catalog' as $$
declare
    me uuid := auth.uid();
    s upwave_shield.settings%rowtype;
    window_start timestamptz;
    hits integer;
    prior_block timestamptz;
    reason text := p_kind;
    block_for interval;
    db_bytes bigint;
    storage_bytes bigint;
    pressure numeric := 0;
    limit_count integer;
begin
    if me is null then raise exception 'shield_auth_required'; end if;
    select * into s from upwave_shield.settings where id;
    if not coalesce(s.enabled,true) then return; end if;
    select pg_database_size(current_database()) into db_bytes;
    select coalesce(sum(case when metadata->>'size' ~ '^[0-9]+$' then (metadata->>'size')::bigint else 0 end),0) into storage_bytes from storage.objects;
    pressure := greatest(db_bytes::numeric/nullif(s.db_limit_bytes,0), storage_bytes::numeric/nullif(s.storage_limit_bytes,0));
    select blocked_until into prior_block from upwave_shield.restrictions where user_id=me;
    if prior_block is not null and prior_block > clock_timestamp() then
        raise exception 'shield_restricted' using detail=prior_block::text;
    end if;
    window_start := clock_timestamp() - make_interval(secs => case p_kind
        when 'message_rate' then s.message_window_seconds
        when 'duplicate' then s.duplicate_window_seconds
        when 'search_rate' then s.search_window_seconds
        when 'group_rate' then s.group_window_seconds
        when 'upload_rate' then s.upload_window_seconds
        else s.message_window_seconds end);
    select count(*) into hits from upwave_shield.events e
    where e.user_id=me and e.kind=p_kind and e.created_at>=window_start
      and (p_fingerprint is null or e.fingerprint=p_fingerprint);
    limit_count := case p_kind
        when 'message_rate' then s.message_limit
        when 'duplicate' then s.duplicate_limit
        when 'search_rate' then s.search_limit
        when 'group_rate' then s.group_limit
        when 'upload_rate' then s.upload_limit
        else 1 end;
    if pressure >= .95 then limit_count := greatest(1, floor(limit_count*.50));
    elsif pressure >= .85 then limit_count := greatest(1, floor(limit_count*.70));
    elsif pressure >= .70 then limit_count := greatest(1, floor(limit_count*.85));
    end if;
    if hits >= limit_count then
        insert into upwave_shield.events(user_id,kind,chat_id,fingerprint,details)
            values(me,p_kind,p_chat,p_fingerprint,jsonb_build_object('hits',hits+1));
        insert into upwave_shield.restrictions as r(user_id,strikes,blocked_until,last_reason)
            values(me,1,clock_timestamp()+interval '5 minutes',reason)
            on conflict(user_id) do update set strikes=r.strikes+1,
                blocked_until=clock_timestamp()+least(interval '1 hour',interval '5 minutes' * power(2,r.strikes)),
                last_reason=excluded.last_reason,updated_at=clock_timestamp();
        select blocked_until into prior_block from upwave_shield.restrictions where user_id=me;
        raise exception 'shield_rate_limited' using detail=prior_block::text;
    end if;
    insert into upwave_shield.events(user_id,kind,chat_id,fingerprint) values(me,p_kind,p_chat,p_fingerprint);
end;
$$;
revoke all on function upwave_shield.enforce(text,uuid,text) from public,anon,authenticated;

create function upwave_shield.message_guard() returns trigger
language plpgsql security definer set search_path = upwave_shield,public,pg_catalog as $$
declare fingerprint text;
begin
    if auth.uid() is null or new.sender_id is distinct from auth.uid() then raise exception 'shield_auth_required'; end if;
    if length(coalesce(new.content,'')) > 4000 then raise exception 'shield_message_too_long'; end if;
    fingerprint := md5(lower(regexp_replace(btrim(coalesce(new.content,'')), '\s+', ' ', 'g')));
    perform upwave_shield.enforce('message_rate',new.chat_id,fingerprint);
    if (select count(*) from public.messages m where m.chat_id=new.chat_id and m.sender_id=auth.uid()
        and m.created_at >= clock_timestamp()-interval '10 minutes'
        and md5(lower(regexp_replace(btrim(m.content), '\s+', ' ', 'g'))) = fingerprint)
        >= (select duplicate_limit from upwave_shield.settings where id) then
        insert into upwave_shield.events(user_id,kind,chat_id,fingerprint,details)
            values(auth.uid(),'duplicate',new.chat_id,fingerprint,'{"counted":true}'::jsonb);
        insert into upwave_shield.restrictions as r(user_id,strikes,blocked_until,last_reason)
            values(auth.uid(),1,clock_timestamp()+interval '5 minutes','duplicate')
            on conflict(user_id) do update set strikes=r.strikes+1,
                blocked_until=clock_timestamp()+least(interval '1 hour',interval '5 minutes' * power(2,r.strikes)),
                last_reason='duplicate',updated_at=clock_timestamp();
        raise exception 'shield_duplicate_message';
    end if;
    return new;
end;
$$;
drop trigger if exists upwave_shield_message_guard on public.messages;
create trigger upwave_shield_message_guard before insert on public.messages
for each row execute function upwave_shield.message_guard();

create function upwave_shield.group_guard() returns trigger
language plpgsql security definer set search_path = upwave_shield,public,pg_catalog as $$
begin
    if new.type::text='group' and auth.uid() is not null then perform upwave_shield.enforce('group_rate'); end if;
    return new;
end;
$$;
drop trigger if exists upwave_shield_group_guard on public.chats;
create trigger upwave_shield_group_guard before insert on public.chats
for each row execute function upwave_shield.group_guard();

create function upwave_shield.upload_guard() returns trigger
language plpgsql security definer set search_path = upwave_shield,public,pg_catalog as $$
begin
    if new.bucket_id='upwave-chat' and auth.uid() is not null then
        if coalesce((new.metadata->>'size')::bigint,0) > 26214400 then raise exception 'shield_file_too_large'; end if;
        perform upwave_shield.enforce('upload_rate');
    end if;
    return new;
end;
$$;
drop trigger if exists upwave_shield_upload_guard on storage.objects;
create trigger upwave_shield_upload_guard before insert on storage.objects
for each row execute function upwave_shield.upload_guard();

create function upwave_shield.update_settings(p_values jsonb) returns jsonb
language plpgsql security definer set search_path = upwave_shield,public,pg_catalog as $$
begin
    if not upwave_shield.is_owner() then raise exception 'access_denied'; end if;
    update settings set enabled=coalesce((p_values->>'enabled')::boolean,enabled),
        message_window_seconds=coalesce((p_values->>'message_window_seconds')::int,message_window_seconds),
        message_limit=coalesce((p_values->>'message_limit')::int,message_limit),
        duplicate_window_seconds=coalesce((p_values->>'duplicate_window_seconds')::int,duplicate_window_seconds),
        duplicate_limit=coalesce((p_values->>'duplicate_limit')::int,duplicate_limit),
        search_window_seconds=coalesce((p_values->>'search_window_seconds')::int,search_window_seconds),
        search_limit=coalesce((p_values->>'search_limit')::int,search_limit),
        group_window_seconds=coalesce((p_values->>'group_window_seconds')::int,group_window_seconds),
        group_limit=coalesce((p_values->>'group_limit')::int,group_limit),
        upload_window_seconds=coalesce((p_values->>'upload_window_seconds')::int,upload_window_seconds),
        upload_limit=coalesce((p_values->>'upload_limit')::int,upload_limit),
        updated_at=clock_timestamp(),updated_by=auth.uid() where id;
    return upwave_shield.config();
end;
$$;

create function upwave_search_messages(p_query text, p_chat uuid default null, p_offset integer default 0)
returns jsonb language plpgsql security definer set search_path = 'upwave_shield,public,pg_catalog' as $$
declare result jsonb;
begin
    perform upwave_shield.enforce('search_rate');
    if length(btrim(coalesce(p_query,''))) not between 1 and 120 then raise exception 'invalid_search'; end if;
    select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) into result from (
        select m.id,m.chat_id,m.sender_id,m.content,m.created_at
        from public.messages m join public.chat_members cm on cm.chat_id=m.chat_id and cm.user_id=auth.uid()
        where (p_chat is null or m.chat_id=p_chat)
          and upwave_chat.visible(m)
          and m.content ilike '%'||replace(replace(replace(btrim(p_query),'%','\\%'),'_','\\_'),'\\','\\\\')||'%' escape '\\'
        order by m.created_at desc,m.id desc
        limit 50 offset greatest(0,least(p_offset,10000))
    ) x;
    return result;
end;
$$;
revoke all on function public.upwave_search_messages(text,uuid,integer) from public,anon;
grant execute on function public.upwave_search_messages(text,uuid,integer) to authenticated;

create function upwave_shield.metrics() returns jsonb
language plpgsql security definer set search_path = upwave_shield,public,pg_catalog as $$
declare db_bytes bigint; storage_bytes bigint; storage_known boolean; s upwave_shield.settings%rowtype;
begin
    if not upwave_shield.is_owner() then raise exception 'access_denied'; end if;
    select * into s from settings where id;
    select pg_database_size(current_database()) into db_bytes;
    select count(*) filter (where metadata->>'size' ~ '^[0-9]+$') = count(*),
        coalesce(sum(case when metadata->>'size' ~ '^[0-9]+$' then (metadata->>'size')::bigint else 0 end),0)
        into storage_known, storage_bytes from storage.objects;
    return jsonb_build_object('databaseBytes',db_bytes,'databaseLimitBytes',s.db_limit_bytes,
        'storageBytes',case when storage_known then storage_bytes else null end,'storageLimitBytes',s.storage_limit_bytes,
        'databasePercent',round(100.0*db_bytes/nullif(s.db_limit_bytes,0),2),
        'storagePercent',case when storage_known then round(100.0*storage_bytes/nullif(s.storage_limit_bytes,0),2) else null end,
        'storageMeasured',storage_known,
        'mode',case when greatest(db_bytes::numeric/s.db_limit_bytes,case when storage_known then storage_bytes::numeric/s.storage_limit_bytes else 0 end)>=.95 then 'critical'
            when greatest(db_bytes::numeric/s.db_limit_bytes,case when storage_known then storage_bytes::numeric/s.storage_limit_bytes else 0 end)>=.85 then 'strict'
            when greatest(db_bytes::numeric/s.db_limit_bytes,case when storage_known then storage_bytes::numeric/s.storage_limit_bytes else 0 end)>=.70 then 'guarded' else 'normal' end);
end;
$$;
create function upwave_shield.recent_events(p_limit integer default 50) returns jsonb
language sql security definer set search_path=upwave_shield,public,pg_catalog as $$
    select case when upwave_shield.is_owner() then coalesce(jsonb_agg(to_jsonb(e) order by e.created_at desc),'[]'::jsonb)
        else '[]'::jsonb end from (select * from upwave_shield.events
        where details ? 'hits' or kind in ('duplicate','suspicious')
        order by created_at desc limit least(greatest(p_limit,1),200)) e
$$;
create function public.upwave_shield_metrics() returns jsonb language sql security definer set search_path='' as $$ select upwave_shield.metrics() $$;
create function public.upwave_shield_recent_events(p_limit integer default 50) returns jsonb language sql security definer set search_path='' as $$ select upwave_shield.recent_events(p_limit) $$;
create function public.upwave_shield_config() returns jsonb language sql security definer set search_path='' as $$ select upwave_shield.config() $$;
create function public.upwave_shield_update_settings(p_values jsonb) returns jsonb language sql security definer set search_path='' as $$ select upwave_shield.update_settings(p_values) $$;
revoke all on function upwave_shield.metrics(),upwave_shield.recent_events(integer),upwave_shield.config(),upwave_shield.update_settings(jsonb),public.upwave_shield_metrics(),public.upwave_shield_recent_events(integer),public.upwave_shield_config(),public.upwave_shield_update_settings(jsonb) from public,anon,authenticated;
grant usage on schema upwave_shield to authenticated;
grant execute on function upwave_shield.metrics(),upwave_shield.recent_events(integer),upwave_shield.config(),upwave_shield.update_settings(jsonb),public.upwave_shield_metrics(),public.upwave_shield_recent_events(integer),public.upwave_shield_config(),public.upwave_shield_update_settings(jsonb) to authenticated;

commit;
