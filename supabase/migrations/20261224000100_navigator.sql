begin;
create schema if not exists upwave_navigator;
revoke all on schema upwave_navigator from public, anon, authenticated;

create table if not exists upwave_navigator.locations (
    id uuid primary key default gen_random_uuid(),
    title text not null check (length(btrim(title)) between 2 and 120),
    description text not null default '' check (length(description) <= 1200),
    category text not null check (category in ('base','build','farm','portal','city','other')),
    dimension text not null check (dimension in ('overworld','nether','end')),
    x integer not null check (x between -30000000 and 30000000),
    y integer not null check (y between -2048 and 2048),
    z integer not null check (z between -30000000 and 30000000),
    image_url text check (image_url is null or length(image_url) <= 300000),
    owner_id uuid not null references public.profiles(id),
    created_by uuid not null references public.profiles(id),
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);
create index if not exists navigator_locations_dimension on upwave_navigator.locations(dimension, category, updated_at desc);
create index if not exists navigator_locations_coords on upwave_navigator.locations(dimension, x, z);

create table if not exists upwave_navigator.favorites (
    user_id uuid not null references public.profiles(id) on delete cascade,
    location_id uuid not null references upwave_navigator.locations(id) on delete cascade,
    created_at timestamptz not null default now(),
    primary key(user_id, location_id)
);

alter table upwave_navigator.locations enable row level security;
alter table upwave_navigator.favorites enable row level security;
create policy navigator_read_locations on upwave_navigator.locations for select to authenticated using (true);
create policy navigator_manage_locations on upwave_navigator.locations for all to authenticated
    using (exists(select 1 from public.profiles where id=auth.uid() and role in ('admin','owner')))
    with check (exists(select 1 from public.profiles where id=auth.uid() and role in ('admin','owner')));
create policy navigator_read_favorites on upwave_navigator.favorites for select to authenticated using (user_id=auth.uid());
create policy navigator_write_favorites on upwave_navigator.favorites for insert to authenticated with check (user_id=auth.uid());
create policy navigator_delete_favorites on upwave_navigator.favorites for delete to authenticated using (user_id=auth.uid());

grant usage on schema upwave_navigator to authenticated;
grant select on upwave_navigator.locations to authenticated;
grant select,insert,delete on upwave_navigator.favorites to authenticated;
grant insert,update,delete on upwave_navigator.locations to authenticated;

create function public.upwave_navigator_list(p_dimension text default 'overworld', p_category text default null, p_query text default '', p_favorites_only boolean default false)
returns jsonb language sql stable security definer set search_path=upwave_navigator, public, pg_catalog as $$
    select coalesce(jsonb_agg(to_jsonb(x) order by x.updated_at desc), '[]'::jsonb) from (
        select l.*, coalesce(p.display_name,p.username) as owner_name, exists(select 1 from favorites f where f.location_id=l.id and f.user_id=auth.uid()) as favorite
        from locations l left join public.profiles p on p.id=l.owner_id where l.dimension=p_dimension and (p_category is null or p_category='all' or l.category=p_category)
        and (not p_favorites_only or exists(select 1 from favorites f where f.location_id=l.id and f.user_id=auth.uid()))
        and (p_query='' or (l.title||' '||l.description||' '||l.x||' '||l.y||' '||l.z) ilike '%'||p_query||'%')
    ) x
$$;
create function public.upwave_navigator_favorite(p_location uuid, p_favorite boolean) returns void
language plpgsql security definer set search_path=upwave_navigator, public, pg_catalog as $$
begin
    if auth.uid() is null then raise exception 'access_denied'; end if;
    if p_favorite then insert into favorites(user_id,location_id) values(auth.uid(),p_location) on conflict do nothing;
    else delete from favorites where user_id=auth.uid() and location_id=p_location; end if;
end; $$;
create function public.upwave_navigator_manage(p_action text, p_id uuid default null, p_values jsonb default '{}') returns jsonb
language plpgsql security definer set search_path=upwave_navigator, public, pg_catalog as $$
declare row locations%rowtype; me uuid:=auth.uid();
begin
    if not exists(select 1 from public.profiles where id=me and role in ('admin','owner')) then raise exception 'access_denied'; end if;
    if p_action='delete' then delete from locations where id=p_id; return '{}'::jsonb; end if;
    if p_action='create' then insert into locations(title,description,category,dimension,x,y,z,image_url,owner_id,created_by) values(p_values->>'title',coalesce(p_values->>'description',''),p_values->>'category',p_values->>'dimension',(p_values->>'x')::int,(p_values->>'y')::int,(p_values->>'z')::int,p_values->>'image_url',me,me) returning * into row;
    elsif p_action='update' then update locations set title=p_values->>'title',description=coalesce(p_values->>'description',''),category=p_values->>'category',dimension=p_values->>'dimension',x=(p_values->>'x')::int,y=(p_values->>'y')::int,z=(p_values->>'z')::int,image_url=p_values->>'image_url',updated_at=now() where id=p_id returning * into row;
    else raise exception 'invalid_action'; end if;
    return to_jsonb(row);
end; $$;
revoke all on function public.upwave_navigator_list(text,text,text,boolean), public.upwave_navigator_favorite(uuid,boolean), public.upwave_navigator_manage(text,uuid,jsonb) from public,anon;
grant execute on function public.upwave_navigator_list(text,text,text,boolean), public.upwave_navigator_favorite(uuid,boolean), public.upwave_navigator_manage(text,uuid,jsonb) to authenticated;
commit;
