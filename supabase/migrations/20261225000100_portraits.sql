-- Requires existing Upwave profile RPCs, chat tools and group spaces.
begin;
create schema if not exists upwave_portrait;
revoke all on schema upwave_portrait from public, anon, authenticated;

create table upwave_portrait.preferences (
    uid uuid primary key references public.profiles(id) on delete cascade,
    accent text not null check (accent ~ '^#[0-9a-fA-F]{6}$'),
    shape text not null check (shape in ('soft','circle','leaf')),
    motif text not null check (motif in ('swell','ridge','orbit')),
    x integer not null check (x between 0 and 100),
    y integer not null check (y between 0 and 100),
    zoom integer not null check (zoom between 100 and 220),
    status text not null check (length(status)<=90),
    expires timestamptz,
    interests text not null check (length(interests)<=80),
    share_status boolean not null, share_interests boolean not null,
    share_groups boolean not null, share_media boolean not null
);
alter table upwave_portrait.preferences enable row level security;
revoke all on upwave_portrait.preferences from public, anon, authenticated;

-- Only the owner's row is writable. The legacy RPC remains responsible for
-- identity, storage paths, country and birthday. A failure rolls back both.
create function upwave_portrait.store_card(p_card jsonb)
returns timestamptz language plpgsql security definer set search_path='' as $$
declare p_user uuid:=auth.uid(); expiry timestamptz; duration integer; previous upwave_portrait.preferences;
begin
    if p_user is null then raise exception 'access_denied'; end if;
    select * into previous from upwave_portrait.preferences where uid=p_user for update;
    duration := (p_card->>'duration')::integer;
    if duration = -1 then
        expiry := previous.expires;
    elsif duration in (60,240,1440,10080) then
        expiry := now()+make_interval(mins=>duration);
    elsif duration is distinct from 0 then raise exception 'invalid_duration'; end if;
    if p_card->>'status'='' then expiry:=null; end if;
    insert into upwave_portrait.preferences values (p_user,p_card->>'accent',p_card->>'shape',p_card->>'motif',
        (p_card->>'x')::int,(p_card->>'y')::int,(p_card->>'zoom')::int,p_card->>'status',expiry,p_card->>'interests',
        (p_card->>'shareStatus')::boolean,(p_card->>'shareInterests')::boolean,
        (p_card->>'shareGroups')::boolean,(p_card->>'shareMedia')::boolean)
    on conflict(uid) do update set accent=excluded.accent,shape=excluded.shape,motif=excluded.motif,
        x=excluded.x,y=excluded.y,zoom=excluded.zoom,status=excluded.status,expires=excluded.expires,
        interests=excluded.interests,share_status=excluded.share_status,share_interests=excluded.share_interests,
        share_groups=excluded.share_groups,share_media=excluded.share_media;
    return expiry;
end $$;
revoke all on function upwave_portrait.store_card(jsonb) from public,anon;
grant usage on schema upwave_portrait to authenticated;
grant execute on function upwave_portrait.store_card(jsonb) to authenticated;

create function public.upwave_portrait_save(p_user uuid,p_changes jsonb,p_settings jsonb,p_card jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare saved jsonb;
begin
    if auth.uid() is null or p_user is distinct from auth.uid() then raise exception 'access_denied'; end if;
    saved:=public.upwave_save_profile(p_user,p_changes,
        p_settings || jsonb_build_object('frameColor',coalesce(public.upwave_profile_details(p_user)->>'frameColor','#ffffff')));
    if saved is null then raise exception 'profile_not_saved'; end if;
    return saved || jsonb_build_object('expires',upwave_portrait.store_card(p_card));
end $$;

create function public.upwave_portrait(p_user uuid, p_section text default 'card',
    p_before timestamptz default null,p_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare me uuid:=auth.uid(); own boolean:=me=p_user; pref upwave_portrait.preferences; result jsonb;
begin
    if me is null or not exists(select from public.profiles where id=me) then raise exception 'access_denied'; end if;
    if not own and not exists(select from public.chat_members a join public.chat_members b using(chat_id)
        where a.user_id=me and b.user_id=p_user) then return '{}'::jsonb; end if;
    select * into pref from upwave_portrait.preferences where uid=p_user;
    if p_section='card' then
        result:=jsonb_strip_nulls(jsonb_build_object('accent',pref.accent,'shape',pref.shape,'motif',pref.motif,
            'x',pref.x,'y',pref.y,'zoom',pref.zoom,
            'interests',case when own or pref.share_interests then pref.interests end,
            'shareGroups',coalesce(pref.share_groups,true),'shareMedia',coalesce(pref.share_media,true)));
        if own then result:=result||jsonb_strip_nulls(jsonb_build_object('shareStatus',pref.share_status,'shareInterests',pref.share_interests)); end if;
        if (own or pref.share_status) and (pref.expires is null or pref.expires>now()) then
            result:=result||jsonb_build_object('status',pref.status,'expires',pref.expires);
        end if;
        return result;
    end if;
    if own then return '[]'::jsonb; end if;
    if p_section='groups' and coalesce(pref.share_groups,true) then
        select jsonb_agg(q) into result from (
            select c.id,c.name from public.chat_members a join public.chat_members b using(chat_id)
            join public.chats c on c.id=a.chat_id where a.user_id=me and b.user_id=p_user and c.type='group'
            order by lower(c.name),c.id
        ) q;
    elsif p_section='media' and coalesce(pref.share_media,true) then
        select jsonb_agg(q) into result from (
            select m.id,m.created_at,e.payload->>'kind' as kind,e.payload->>'path' as path,e.payload->>'name' as name
            from public.chat_members a join public.chat_members b using(chat_id)
            join public.chats c on c.id=a.chat_id join public.messages m on m.chat_id=c.id
            join upwave_chat.extras e on e.id=m.id
            where a.user_id=me and b.user_id=p_user and c.type='direct' and upwave_chat.allowed(c.id)
            and m.sender_id in (me,p_user) and upwave_chat.visible(m)
            and e.payload->>'kind' in ('photo','video','file') and e.payload->>'path' is not null
            and (p_before is null or (m.created_at,m.id)<(p_before,p_id))
            order by m.created_at desc,m.id desc limit 21
        ) q;
    end if;
    return coalesce(result,'[]'::jsonb);
end $$;
revoke all on function public.upwave_portrait(uuid,text,timestamptz,uuid),public.upwave_portrait_save(uuid,jsonb,jsonb,jsonb) from public,anon;
grant execute on function public.upwave_portrait(uuid,text,timestamptz,uuid),public.upwave_portrait_save(uuid,jsonb,jsonb,jsonb) to authenticated;
commit;
