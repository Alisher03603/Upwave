-- Return the whole location record. An alias named x collides with the X coordinate.
create or replace function public.upwave_navigator_list(
    p_dimension text default 'overworld', p_category text default null,
    p_query text default '', p_favorites_only boolean default false
) returns jsonb language sql stable security definer set search_path = '' as $$
    select coalesce(jsonb_agg(to_jsonb(place.*) order by place.updated_at desc, place.id), '[]'::jsonb)
    from (
        select l.*, coalesce(nullif(p.display_name, ''),p.username) as owner_name,
               f.location_id is not null as favorite
        from upwave_navigator.locations l
        join public.profiles p on p.id = l.owner_id
        left join upwave_navigator.favorites f on f.location_id = l.id and f.user_id = auth.uid()
        where auth.uid() is not null and l.dimension = p_dimension
          and (p_category is null or p_category = 'all' or l.category = p_category)
          and (not p_favorites_only or f.location_id is not null)
          and (p_query = '' or concat_ws(' ',l.title,l.description,p.display_name,p.username,l.x,l.y,l.z)
              ilike '%' || p_query || '%')
    ) as place
$$;
