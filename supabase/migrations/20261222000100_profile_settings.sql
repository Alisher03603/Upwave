-- Requires 20261221000200_profiles.sql. Existing covers and avatar paths stay valid.
begin;

update storage.buckets
set file_size_limit = 20971520,
    allowed_mime_types = array['image/jpeg','image/png','image/webp','video/mp4','video/webm']
where id = 'upwave-banners';

-- Keep private details out of the publicly readable profiles columns.
create table public.upwave_profile_settings (
    user_id uuid primary key references public.profiles(id) on delete cascade,
    frame_color text not null default '#ffffff' check (frame_color ~ '^#[0-9a-fA-F]{6}$'),
    birth_date date check (birth_date between date '1900-01-01' and current_date),
    country text check (country ~ '^[A-Z]{2}$'),
    show_birthday boolean not null default false,
    show_country boolean not null default false
);

alter table public.upwave_profile_settings enable row level security;
revoke all on public.upwave_profile_settings from public, anon, authenticated;
grant select, insert, update on public.upwave_profile_settings to authenticated;
create policy upwave_settings_owner on public.upwave_profile_settings
    for all to authenticated
    using (user_id = (select auth.uid()))
    with check (user_id = (select auth.uid()));

-- The full birth date is only ever sent to the owner.
create function public.upwave_profile_details(p_user uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
    with access_flags as (
        select p_user = auth.uid() as own,
            exists (
                select 1 from public.chat_members me
                join public.chat_members peer on peer.chat_id = me.chat_id
                where me.user_id = auth.uid() and peer.user_id = p_user
            ) as shared
    )
    select jsonb_strip_nulls(jsonb_build_object(
        'frameColor', coalesce(s.frame_color, '#ffffff'),
        'birthDate', case when a.own then s.birth_date end,
        'birthday', case when a.shared and s.show_birthday then to_char(s.birth_date, 'MM-DD') end,
        'country', case when a.own or (a.shared and s.show_country) then s.country end,
        'showBirthday', case when a.own then s.show_birthday end,
        'showCountry', case when a.own then s.show_country end
    ))
    from access_flags a left join public.upwave_profile_settings s on s.user_id = p_user
    where a.own or a.shared;
$$;

-- Apply all changes in one transaction. Only the listed fields are writable.
create function public.upwave_save_profile(p_user uuid, p_changes jsonb, p_settings jsonb)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
    saved jsonb;
begin
    if auth.uid() is null or p_user is distinct from auth.uid() then
        raise exception 'Not your profile' using errcode = '42501';
    end if;
    if coalesce(length(btrim(p_changes->>'display_name')), 0) not between 1 and 50
       or length(p_changes->>'bio') > 160
       or (p_changes ? 'username' and coalesce(p_changes->>'username','') !~ '^[a-z0-9_]{4,20}$')
       or (p_changes->>'banner_path' is not null and
           split_part(p_changes->>'banner_path', '/', 1) <> p_user::text)
       or (p_changes->>'avatar_path' is not null and
           split_part(p_changes->>'avatar_path', '/', 1) <> p_user::text)
    then
        raise exception 'Invalid profile data' using errcode = '22023';
    end if;

    update public.profiles p set
        display_name = btrim(p_changes->>'display_name'),
        bio = coalesce(p_changes->>'bio', ''),
        username = coalesce(p_changes->>'username', p.username),
        avatar_url = case when p_changes ? 'avatar_url' then p_changes->>'avatar_url' else p.avatar_url end,
        avatar_path = case when p_changes ? 'avatar_path' then p_changes->>'avatar_path' else p.avatar_path end,
        banner_path = case when p_changes ? 'banner_path' then p_changes->>'banner_path' else p.banner_path end
    where p.id = p_user
    returning jsonb_build_object('id', p.id, 'username', p.username, 'display_name', p.display_name, 'bio', p.bio) into saved;
    if saved is null then raise exception 'Profile not found' using errcode = '42501'; end if;

    insert into public.upwave_profile_settings
        (user_id, frame_color, birth_date, country, show_birthday, show_country)
    values (p_user, p_settings->>'frameColor', (p_settings->>'birthDate')::date,
        p_settings->>'country', (p_settings->>'showBirthday')::boolean, (p_settings->>'showCountry')::boolean)
    on conflict (user_id) do update set
        frame_color = excluded.frame_color, birth_date = excluded.birth_date,
        country = excluded.country, show_birthday = excluded.show_birthday, show_country = excluded.show_country;
    return saved;
end;
$$;
revoke all on function public.upwave_profile_details(uuid) from public, anon;
revoke all on function public.upwave_save_profile(uuid, jsonb, jsonb) from public, anon;
grant execute on function public.upwave_profile_details(uuid) to authenticated;
grant execute on function public.upwave_save_profile(uuid, jsonb, jsonb) to authenticated;

commit;
