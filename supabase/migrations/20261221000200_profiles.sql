begin;

-- A null path leaves existing profiles on the default cover.
alter table public.profiles add column if not exists banner_path text;
alter table public.profiles enable row level security;
revoke update on public.profiles from public, anon, authenticated;
revoke update (role, id, created_at) on public.profiles from public, anon, authenticated;
grant update (display_name, username, bio, avatar_url, avatar_path, banner_path)
    on public.profiles to authenticated;
grant select (banner_path) on public.profiles to authenticated;

create policy upwave_profile_edit on public.profiles for update to authenticated
    using (id = (select auth.uid())) with check (id = (select auth.uid()));
create policy upwave_profile_owner_only on public.profiles as restrictive for update to public
    using (id = (select auth.uid())) with check (id = (select auth.uid()));

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('upwave-banners', 'upwave-banners', false, 5242880,
    array['image/jpeg','image/png','image/webp']);

create policy upwave_cover_read on storage.objects for select to authenticated
    using (bucket_id = 'upwave-banners');
create policy upwave_cover_add on storage.objects for insert to authenticated
    with check (bucket_id = 'upwave-banners' and (storage.foldername(name))[1] = auth.uid()::text);
create policy upwave_cover_remove on storage.objects for delete to authenticated
    using (bucket_id = 'upwave-banners' and (storage.foldername(name))[1] = auth.uid()::text);

-- Keep existing avatar policies, but restrict writes to the user's own directory.
create policy upwave_image_insert_guard on storage.objects as restrictive for insert to public
    with check (bucket_id not in ('avatars','upwave-banners')
        or (storage.foldername(name))[1] = auth.uid()::text);
create policy upwave_image_update_guard on storage.objects as restrictive for update to public
    using (bucket_id not in ('avatars','upwave-banners')
        or (storage.foldername(name))[1] = auth.uid()::text)
    with check (bucket_id not in ('avatars','upwave-banners')
        or (storage.foldername(name))[1] = auth.uid()::text);
create policy upwave_image_delete_guard on storage.objects as restrictive for delete to public
    using (bucket_id not in ('avatars','upwave-banners')
        or (storage.foldername(name))[1] = auth.uid()::text);
create policy upwave_cover_authenticated on storage.objects as restrictive for select to public
    using (bucket_id <> 'upwave-banners' or auth.uid() is not null);

-- Each browser tab has a separate lease. Hidden tabs cannot hide other devices.
create table public.upwave_activity (
    user_id uuid not null references public.profiles(id) on delete cascade,
    tab_id uuid not null,
    visible boolean not null,
    seen_at timestamptz not null,
    primary key (user_id, tab_id)
);
alter table public.upwave_activity enable row level security;
revoke all on public.upwave_activity from public, anon, authenticated;

create function public.upwave_heartbeat(p_tab uuid, p_visible boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare
    me uuid := auth.uid();
begin
    if me is null then raise exception 'Authentication required'; end if;
    insert into public.upwave_activity (user_id, tab_id, visible, seen_at)
    values (me, p_tab, p_visible, now())
    on conflict (user_id, tab_id) do update set visible = excluded.visible, seen_at = excluded.seen_at;
    delete from public.upwave_activity
    where user_id = me and seen_at < now() - interval '75 seconds';
end;
$$;

create function public.upwave_status(p_user uuid)
returns table (online boolean, last_seen timestamptz)
language sql stable security definer set search_path = '' as $$
    select bool_or(a.visible and a.seen_at > now() - interval '75 seconds'), max(a.seen_at)
    from public.upwave_activity a
    where a.user_id = p_user and (p_user = auth.uid() or exists (
        select 1 from public.chat_members me
        join public.chat_members peer on peer.chat_id = me.chat_id
        where me.user_id = auth.uid() and peer.user_id = p_user
    ));
$$;
revoke all on function public.upwave_heartbeat(uuid, boolean) from public, anon;
revoke all on function public.upwave_status(uuid) from public, anon;
grant execute on function public.upwave_heartbeat(uuid, boolean) to authenticated;
grant execute on function public.upwave_status(uuid) to authenticated;
commit;
