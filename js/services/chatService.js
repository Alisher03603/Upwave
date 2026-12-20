
import { supabase } from "./supabase.js";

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
        .order("created_at", { ascending: false });

    if (error) {
        console.error("Ошибка загрузки чатов:", error);
        throw new Error("Не удалось загрузить список чатов.");
    }

    return (data || []).map(chat => {
        const members = (chat.chat_members || [])
            .map(member => member.profiles)
            .filter(Boolean);

        const otherMembers = members.filter(
            member => member.id !== userId
        );

        const isGroup = chat.type === "group";
        const otherUser = otherMembers[0];

        const name = isGroup
            ? (chat.name || "Групповой чат")
            : (
                otherUser?.display_name
                || otherUser?.username
                || "Пользователь"
            );

        return {
            id: chat.id,
            name,
            type: chat.type,
            description: chat.description || "",

            // Данные собеседника
            userId: isGroup ? null : (otherUser?.id || null),
            username: isGroup ? "" : (otherUser?.username || ""),

            avatar: isGroup
                ? "👥"
                : (name.charAt(0).toUpperCase() || "?"),

            avatarUrl: isGroup
                ? null
                : (otherUser?.avatar_url || null),

            status: isGroup
                ? `${members.length} участников`
                : "",

            lastMessage: "",
            time: "",
            messages: [],
            members
        };
    });
}

/* ==============================
   ПОИСК ПОЛЬЗОВАТЕЛЕЙ
============================== */

export async function searchUsers(query, currentUserId) {
    const username = query.trim()
        .replace(/^@/, "")
        .toLowerCase();

    if (username.length < 2) {
        return [];
    }

    const { data, error } = await supabase
        .from("profiles")
        .select("id, username, display_name, avatar_url")
        .ilike("username", `${username}%`)
        .neq("id", currentUserId)
        .limit(10);

    if (error) {
        console.error("Ошибка поиска пользователей:", error);
        throw new Error("Не удалось выполнить поиск.");
    }

    return data || [];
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

export async function loadChatMessages(chatId, currentUserId) {
    const { data, error } = await supabase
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
        .eq("chat_id", chatId)
        .order("created_at", { ascending: true });

    if (error) {
        console.error("Ошибка загрузки сообщений:", error);
        throw new Error("Не удалось загрузить сообщения.");
    }

    return (data || []).map(message => ({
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

        own: message.sender_id === currentUserId,
        senderId: message.sender_id,
        createdAt: message.created_at
    }));
}

/* ==============================
   ОТПРАВКА СООБЩЕНИЯ
============================== */

export async function sendChatMessage(chatId, senderId, content) {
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
