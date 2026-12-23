import { supabase } from "./supabase.js";
import { applyLatest, inboxIndex, applyPreferences } from "./inbox.js";

/* ==============================
   НОРМАЛИЗАЦИЯ НИКНЕЙМА
============================== */

function normalizeNickname(nickname) {
    if (typeof nickname !== "string") {
        return "";
    }

    return nickname.trim().replace(/\s+/g, " ");
}

/* ==============================
   ПЕРВАЯ БУКВА НИКНЕЙМА
============================== */

function getNicknameInitial(nickname) {
    const value = normalizeNickname(nickname);

    if (!value) return "?";

    if (typeof Intl.Segmenter === "function") {
        const segmenter = new Intl.Segmenter("ru", {
            granularity: "grapheme"
        });

        const firstCharacter = segmenter
            .segment(value)
            [Symbol.iterator]()
            .next().value?.segment;

        return firstCharacter?.toLocaleUpperCase("ru-RU") || "?";
    }

    return Array.from(value)[0].toLocaleUpperCase("ru-RU");
}

/* ==============================
   ПОДГОТОВКА ПРОФИЛЯ
============================== */

function normalizeProfile(profile) {
    if (Array.isArray(profile)) {
        profile = profile[0];
    }

    if (!profile) return null;

    const nickname = normalizeNickname(profile.display_name);

    return {
        id: profile.id,
        username: profile.username || "",
        display_name: nickname,
        avatar_url: profile.avatar_url || ""
    };
}

/* ==============================
   ФОРМАТИРОВАНИЕ ПОЛЬЗОВАТЕЛЯ
============================== */

function formatUser(profile) {
    const normalized = normalizeProfile(profile);

    if (!normalized) return null;

    return {
        ...profile,
        ...normalized,

        nickname: normalized.display_name,
        avatar: getNicknameInitial(
            normalized.display_name || normalized.username
        ),
        avatarUrl: normalized.avatar_url || null
    };
}

/* ==============================
   ЗАГРУЗКА СПИСКА ЧАТОВ
============================== */

export async function loadUserChats(userId) {
    if (!userId) {
        throw new Error("Не найден ID пользователя.");
    }

    const { data, error } = await supabase
        .from("chats")
        .select(`
            id,
            name,
            type,
            description,
            created_at,
            messages(id, sender_id, content, created_at),

            user_members:chat_members!inner(
                user_id
            ),

            chat_members(
                user_id,
                profiles(
                    id,
                    username,
                    display_name,
                    avatar_url
                )
            )
        `)
        .eq("user_members.user_id", userId)
        .order("created_at", { referencedTable: "messages", ascending: false })
        .order("id", { referencedTable: "messages", ascending: false })
        .limit(1, { referencedTable: "messages" })
        .order("created_at", { ascending: false });

    if (error) {
        console.error("Ошибка загрузки чатов:", error);
        throw new Error("Не удалось загрузить список чатов.");
    }

    const prefs = await inboxIndex().catch(() => new Map());
    const chats = (data || []).map(chat => {
        const members = (chat.chat_members || [])
            .map(member => normalizeProfile(member.profiles))
            .filter(Boolean);

        const otherMembers = (chat.chat_members || [])
            .filter(member => String(member.user_id) !== String(userId))
            .map(member => normalizeProfile(member.profiles))
            .filter(Boolean);

        const isGroup = chat.type === "group";
        const saved = prefs.get(chat.id)?.saved;
        const otherUser = saved ? members.find(m=>m.id===userId) : otherMembers[0] || null;

        const nickname = isGroup
            ? ""
            : normalizeNickname(otherUser?.display_name);

        const name = isGroup
            ? (chat.name || "Групповой чат")
            : (
                nickname
                || otherUser?.username
                || "Пользователь"
            );

        const avatarUrl = isGroup
            ? null
            : (otherUser?.avatar_url || null);

        const avatar = isGroup
            ? "👥"
            : getNicknameInitial(nickname || otherUser?.username);

        const result = {
            id: chat.id,
            created_at: chat.created_at,

            name,
            type: chat.type,
            description: chat.description || "",

            userId: isGroup
                ? null
                : (otherUser?.id || null),

            username: isGroup
                ? ""
                : (otherUser?.username || ""),

            nickname,

            avatar,
            avatarUrl,

            status: isGroup
                ? `${members.length} участников`
                : "",

            lastMessage: "",
            time: "",

            messages: [],
            members
        };
        applyLatest(result, chat.messages[0]);
        result.unread = 0;
        applyPreferences(result, prefs.get(chat.id));
        return result;
    });
    return chats;
}

/* ==============================
   РЕКОМЕНДУЕМЫЕ ПОЛЬЗОВАТЕЛИ
============================== */

export async function getRecommendedUsers(currentUserId) {
    if (!currentUserId) {
        throw new Error("Не найден ID пользователя.");
    }

    const { data, error } = await supabase
        .from("profiles")
        .select("id, username, display_name, avatar_url")
        .neq("id", currentUserId)
        .order("username", { ascending: true });

    if (error) {
        console.error(
            "Ошибка загрузки рекомендаций:",
            error
        );

        throw new Error(
            "Не удалось загрузить рекомендуемых пользователей."
        );
    }

    return (data || [])
        .map(formatUser)
        .filter(Boolean);
}

/* ==============================
   ПОИСК ПОЛЬЗОВАТЕЛЕЙ
============================== */

export async function searchUsers(query, currentUserId) {
    if (typeof query !== "string" || !currentUserId) {
        return [];
    }

    const username = query
        .trim()
        .replace(/^@+/, "")
        .toLowerCase();

    if (username.length < 2) {
        return [];
    }

    const { data, error } = await supabase
        .from("profiles")
        .select("id, username, display_name, avatar_url")
        .ilike("username", `${username}%`)
        .neq("id", currentUserId)
        .order("username", { ascending: true })
        .limit(20);

    if (error) {
        console.error("Ошибка поиска пользователей:", error);
        throw new Error("Не удалось выполнить поиск.");
    }

    return (data || [])
        .map(formatUser)
        .filter(Boolean);
}

/* ==============================
   СОЗДАНИЕ ЛИЧНОГО ЧАТА
============================== */

export async function createDirectChat(targetUserId) {
    const { data, error } = await supabase.rpc(
        "create_direct_chat",
        {
            target_user_id: targetUserId
        }
    );

    if (error) {
        console.error("Ошибка создания чата:", error);
        throw new Error("Не удалось создать чат.");
    }

    return data;
}

/* ==============================
   ЗАГРУЗКА СООБЩЕНИЙ
============================== */

const PAGE_SIZE = 50;

export async function loadChatMessages(chatId, currentUserId, before = null) {
    let request = supabase
        .from("messages")
        .select(`
            id,
            chat_id,
            sender_id,
            content,
            created_at,
            profiles(
                username,
                display_name
            )
        `)
        .eq("chat_id", chatId);

    if (before) {
        const { createdAt, id } = before;
        request = request.or(
            `created_at.lt.${createdAt},and(created_at.eq.${createdAt},id.lt.${id})`
        );
    }

    const { data, error } = await request
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .limit(PAGE_SIZE + 1);

    if (error) {
        console.error("Ошибка загрузки сообщений:", error);
        throw new Error("Не удалось загрузить сообщения.");
    }

    const messages = data.slice(0, PAGE_SIZE).reverse().map(message => ({
        id: message.id,

        author: message.profiles?.display_name
            || message.profiles?.username
            || "Пользователь",

        text: message.content,

        time: new Date(message.created_at).toLocaleTimeString(
            "ru-RU",
            {
                hour: "2-digit",
                minute: "2-digit"
            }
        ),

        own: String(message.sender_id) === String(currentUserId),
        senderId: message.sender_id,
        createdAt: message.created_at
    }));

    return { messages, hasOlder: data.length > PAGE_SIZE };
}

/* ==============================
   ПОИСК СООБЩЕНИЙ
============================== */

export async function searchChatMessages(query, chatId = null, offset = 0) {
    const words = [
        ...new Set(
            query
                .trim()
                .toLowerCase()
                .split(/\s+/)
                .filter(Boolean)
        )
    ];

    if (words.length === 0) {
        return [];
    }

    function escapeLike(value) {
        return value.replace(/[\\%_]/g, "\\$&");
    }

    let request = supabase
        .from("messages")
        .select(`
            id,
            chat_id,
            sender_id,
            content,
            created_at
        `);

    if (chatId !== null) request = request.eq("chat_id", chatId);
    for (const word of words) {
        request = request.ilike(
            "content",
            `%${escapeLike(word)}%`
        );
    }

    const { data, error } = await request
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .range(offset, offset + 49);

    if (error) {
        console.error("Ошибка поиска сообщений:", error);
        throw new Error("Не удалось выполнить поиск сообщений.");
    }

    return (data || []).map(message => ({
        id: message.id,
        chatId: message.chat_id,
        senderId: message.sender_id,
        text: message.content,

        time: new Date(message.created_at).toLocaleTimeString(
            "ru-RU",
            {
                hour: "2-digit",
                minute: "2-digit"
            }
        ),

        createdAt: message.created_at
    }));
}

/* ==============================
   ОТПРАВКА СООБЩЕНИЯ
============================== */

export async function sendChatMessage(chatId, senderId, content, sendNotification = true) {
    const text = content.trim();

    if (!chatId || !senderId || !text) {
        throw new Error("Некорректные данные сообщения.");
    }

    const { data, error } = await supabase
        .from("messages")
        .insert({
            chat_id: chatId,
            sender_id: senderId,
            content: text
        })
        .select(`
            id,
            chat_id,
            sender_id,
            content,
            created_at
        `)
        .single();

    if (error) {
        console.error("Ошибка отправки сообщения:", error);
        throw new Error("Не удалось отправить сообщение.");
    }

    // Push нужен только для личных сообщений. Сбой уведомления не отменяет отправку.
    if (sendNotification) {
        try {
            const { error: pushError } = await supabase.functions.invoke("upwave-notifications", {
                body: { action: "send", messageId: String(data.id) }
            });
            if (pushError) console.warn("Не удалось отправить push-уведомление:", pushError);
        } catch (pushError) {
            console.warn("Ошибка push-уведомления:", pushError);
        }
    }

    return {
        id: data.id,
        author: "",
        text: data.content,

        time: new Date(data.created_at).toLocaleTimeString(
            "ru-RU",
            {
                hour: "2-digit",
                minute: "2-digit"
            }
        ),

        own: true,
        senderId: data.sender_id,
        createdAt: data.created_at
    };
}