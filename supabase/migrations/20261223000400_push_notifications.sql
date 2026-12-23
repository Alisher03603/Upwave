begin;

set local lock_timeout = '5s';

-- ==========================================
-- 1. PUSH-ПОДПИСКИ УСТРОЙСТВ
-- ==========================================

create table public.upwave_push_subscriptions (
    endpoint text primary key,
    user_id uuid not null
        references public.profiles(id) on delete cascade,

    subscription jsonb not null
        check (jsonb_typeof(subscription) = 'object')
        check (subscription->>'endpoint' = endpoint),

    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

create index upwave_push_subscriptions_user
    on public.upwave_push_subscriptions(user_id);


-- ==========================================
-- 2. ЗАЩИТА ОТ ПОВТОРНЫХ УВЕДОМЛЕНИЙ
-- ==========================================

create table public.upwave_push_deliveries (
    message_id uuid not null
        references public.messages(id) on delete cascade,

    user_id uuid not null
        references public.profiles(id) on delete cascade,

    endpoint text not null,

    sent_at timestamptz not null default now(),

    primary key (message_id, endpoint)
);

create index upwave_push_deliveries_sent_at
    on public.upwave_push_deliveries(sent_at);


-- ==========================================
-- 3. ЗАЩИТА ТАБЛИЦ
-- ==========================================

alter table public.upwave_push_subscriptions
    enable row level security;

alter table public.upwave_push_deliveries
    enable row level security;

revoke all on public.upwave_push_subscriptions
    from public, anon, authenticated;

revoke all on public.upwave_push_deliveries
    from public, anon, authenticated;

grant all on public.upwave_push_subscriptions
    to service_role;

grant all on public.upwave_push_deliveries
    to service_role;


-- ==========================================
-- 4. ОПРЕДЕЛЕНИЕ ПОЛУЧАТЕЛЕЙ
-- ==========================================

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

        coalesce(
            nullif(btrim(sender.display_name), ''),
            nullif(btrim(sender.username), ''),
            'Пользователь'
        )::text,

        message.content,

        message.created_at,

        message.chat_id

    from public.messages as message

    join public.chats as chat
        on chat.id = message.chat_id
        and chat.type = 'direct'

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

    where message.id = p_message_id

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


-- ==========================================
-- 5. ПРАВА НА ВЫЗОВ ФУНКЦИИ
-- ==========================================

revoke all on function public.upwave_push_targets(uuid)
    from public, anon;

grant execute on function public.upwave_push_targets(uuid)
    to authenticated;


-- ==========================================
-- ГОТОВО
-- ==========================================

commit;