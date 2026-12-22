import { supabase } from "./supabase.js";

// Храним только позицию чтения, без текста переписки.
const memory = new Map();
function readCursor(key) {
    try {
        return localStorage.getItem(key) || memory.get(key);
    } catch {
        return memory.get(key);
    }
}

function saveCursor(key, value) {
    memory.set(key, value);
    try {
        localStorage.setItem(key, value);
    } catch {
        // При запрете хранилища отметки действуют до перезагрузки.
    }
}

export function setPreview(chat, message) {
    chat.lastMessage = message?.text || "";
    chat.time = message?.time || "";
    chat.lastMessageAt = message?.createdAt;
    chat.lastMessageId = message?.id;
}

export function applyLatest(chat, row) {
    if (!row) {
        chat.unread = 0;
        setPreview(chat, null);
        return;
    }
    setPreview(chat, {
        id: row.id, text: row.content, senderId: row.sender_id,
        createdAt: row.created_at,
        time: new Date(row.created_at).toLocaleTimeString("ru-RU", {
            hour: "2-digit", minute: "2-digit"
        })
    });
}

function cursor(chat) {
    return chat.lastMessageAt ? chat.lastMessageAt + "|" + chat.lastMessageId : "empty";
}

export function initInbox(chat, userId) {
    chat.readKey = "upwave.read." + userId + "." + chat.id;
    chat.unread = 0;
    if (!readCursor(chat.readKey)) {
        const initialized = readCursor("upwave.inbox." + userId);
        saveCursor(chat.readKey, initialized ? "empty" : cursor(chat));
    }
}

export function finishInboxSetup(userId) {
    saveCursor("upwave.inbox." + userId, "ready");
}

export function markRead(chat) {
    if (!chat.lastMessageAt || String(chat.lastMessageId).startsWith("local-")) return false;
    if (!chat.unread && chat.readPosition === cursor(chat)) return false;
    chat.readPosition = cursor(chat);
    saveCursor(chat.readKey, chat.readPosition);
    const changed = chat.unread > 0;
    chat.unread = 0;
    return changed;
}

export async function refreshInbox(chats, userId, redraw, refreshLatest = false) {
    const snapshots = chats.map(chat => ({ chat, end: cursor(chat) }));
    if (refreshLatest && chats.length) {
        const { data, error } = await supabase.from("chats")
            .select("id, messages(id, sender_id, content, created_at)")
            .in("id", chats.map(chat => chat.id))
            .order("created_at", { referencedTable: "messages", ascending: false })
            .order("id", { referencedTable: "messages", ascending: false })
            .limit(1, { referencedTable: "messages" });
        if (!error) {
            const latest = new Map(data.map(row => [row.id, row.messages[0]]));
            for (const { chat, end } of snapshots) {
                if (latest.has(chat.id) && cursor(chat) === end) applyLatest(chat, latest.get(chat.id));
            }
            redraw();
        }
    }

    // Запрашиваем только число строк и только для изменившихся диалогов.
    async function worker() {
        while (snapshots.length) {
            const { chat } = snapshots.pop();
            const start = readCursor(chat.readKey);
            const end = cursor(chat);
            if (!start || start === end || !chat.lastMessageAt) continue;
            let query = supabase.from("messages")
                .select("id", { count: "exact", head: true })
                .eq("chat_id", chat.id).neq("sender_id", userId);
            if (start !== "empty") {
                const [date, id] = start.split("|");
                if (!Number.isFinite(Date.parse(date)) || !/^[0-9a-f-]+$/i.test(id)) continue;
                query = query.or(`created_at.gt.${date},and(created_at.eq.${date},id.gt.${id})`);
            }
            const { count, error } = await query;
            if (!error && start === readCursor(chat.readKey) && end === cursor(chat)) {
                chat.unread = count;
            }
        }
    }
    await Promise.all([worker(), worker(), worker()]);
    redraw();
}
