begin;
set local lock_timeout='5s';
create or replace function public.upwave_push_targets(
    p_message_id uuid
)
returns table (
    recipient_id uuid,
    sender_name text,
    message_text text,
    message_created_at timestamptz,
    chat_id uuid
)
language sql
stable
security definer
set search_path = pg_catalog, public, upwave_chat, pg_temp
as $$

    select
        recipient.user_id,

        (case when chat.type='group' then coalesce(chat.name,'Группа') || ' · ' else '' end || coalesce(
            nullif(btrim(sender.display_name), ''),
            nullif(btrim(sender.username), ''),
            'Пользователь'
        ))::text,

        message.content,

        message.created_at,

        message.chat_id

    from public.messages as message

    join public.chats as chat
        on chat.id = message.chat_id
        and chat.type in ('direct','group')

    join public.chat_members as author
        on author.chat_id = message.chat_id
        and author.user_id = message.sender_id

    join public.chat_members as recipient
        on recipient.chat_id = message.chat_id
        and recipient.user_id <> message.sender_id

    join public.profiles as sender
        on sender.id = message.sender_id

    left join upwave_chat.positions as position
        on position.chat_id = message.chat_id
        and position.user_id = recipient.user_id

    left join upwave_chat.inbox as preferences
        on preferences.uid = recipient.user_id
        and preferences.cid = message.chat_id

    left join upwave_groups.people member_settings on member_settings.gid=message.chat_id and member_settings.uid=recipient.user_id
    join public.profiles viewer on viewer.id=recipient.user_id
    where message.id = p_message_id
        and message.created_at > now()-interval '10 minutes'
        and (chat.type='direct' or member_settings.alerts='all'
            or (member_settings.alerts='mentions' and ('@'||lower(viewer.username)) =
                any(regexp_split_to_array(lower(message.content),'[^@a-z0-9_]+'))))

        -- Запросить уведомление может только автор сообщения.
        and auth.uid() is not null
        and message.sender_id = auth.uid()

        -- Проверяем, что получатель ещё не очистил переписку.
        and (
            position.cleared_at is null
            or message.created_at > position.cleared_at
        )

        -- Не уведомляем о скрытых сообщениях.
        and not exists (
            select 1
            from upwave_chat.responses as hidden
            where hidden.id = message.id
                and hidden.user_id = recipient.user_id
                and hidden.hidden = true
        )

        -- Не уведомляем, если сообщение уже прочитано.
        -- Используется тот же порядок сравнения,
        -- что и в существующей логике Upwave.
        and (
            position.read_at is null
            or position.read_id is null
            or (
                message.created_at,
                length(message.id::text),
                message.id::text
            ) > (
                position.read_at,
                length(position.read_id),
                position.read_id
            )
        )

        -- Учитываем персональное отключение уведомлений.
        and (
            preferences.quiet_until is null
            or preferences.quiet_until <= now()
        )

        -- Не отправляем push между пользователями,
        -- которые заблокировали друг друга.
        and not exists (
            select 1
            from upwave_chat.blocks as blocked
            where (
                blocked.actor = message.sender_id
                and blocked.peer = recipient.user_id
            )
            or (
                blocked.actor = recipient.user_id
                and blocked.peer = message.sender_id
            )
        );

$$;



revoke all on function public.upwave_push_targets(uuid) from public,anon;
grant execute on function public.upwave_push_targets(uuid) to authenticated;

-- One private topic per recipient. Only the RPC publishes, never the browser.
create policy upwave_typing_read on realtime.messages for select to authenticated
using (extension='broadcast' and realtime.topic()='upwave-type:'||auth.uid()::text);
create policy upwave_typing_guard on realtime.messages as restrictive for select to public
using (realtime.topic() not like 'upwave-type:%' or realtime.topic()='upwave-type:'||auth.uid()::text);
create policy upwave_typing_no_client_send on realtime.messages as restrictive for insert to public
with check (realtime.topic() not like 'upwave-type:%');

create function public.upwave_typing(p_chat uuid,p_active boolean)
returns void language plpgsql security definer set search_path='' as $$
declare me uuid:=auth.uid(); peer uuid;
begin
    if me is null or not upwave_chat.allowed(p_chat) then return; end if;
    select m.user_id into peer from public.chat_members m join public.chats c on c.id=m.chat_id
        where m.chat_id=p_chat and c.type='direct' and m.user_id<>me;
    if peer is null then return; end if;
    perform realtime.send(jsonb_build_object('chat',p_chat,'sender',me,'active',p_active,
        'at',floor(extract(epoch from clock_timestamp())*1000)), 'typing','upwave-type:'||peer::text,true);
end $$;
revoke all on function public.upwave_typing(uuid,boolean) from public,anon;
grant execute on function public.upwave_typing(uuid,boolean) to authenticated;
commit;
