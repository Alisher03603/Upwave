import { supabase } from "./supabase.js";

export function setPreview(chat, message) {
    chat.lastMessage = message?.text || "";
    chat.time = message?.time || "";
    chat.lastMessageAt = message?.createdAt;
    chat.lastMessageId = message?.id;
}

export function applyLatest(chat, row) {
    setPreview(
        chat,
        row && {
            id: row.id,
            text: row.content,
            createdAt: row.created_at,
            time: new Date(row.created_at).toLocaleTimeString("ru-RU", {
                hour: "2-digit",
                minute: "2-digit",
            }),
        },
    );
}

export async function inboxAction(chat, action, value = "") {
    const { data, error } = await supabase.rpc("upwave_inbox", {
        p_chat: chat?.id ?? null,
        p_action: action,
        p_value: String(value),
    });
    if (error) throw error;
    return data;
}

export async function savedItems(kind, query, offset) {
    const { data, error } = await supabase.rpc("upwave_saved", {
        p_kind: kind,
        p_query: query,
        p_offset: offset,
    });
    if (error) throw error;
    return data;
}

export async function inboxIndex() {
    const rows = await inboxAction(null, "list");
    return new Map(rows.map((row) => [row.id, row]));
}

export function applyPreferences(chat, row) {
    if (!row) return;
    const { avatar, ...settings } = row;
    Object.assign(chat, settings);
    if (row.saved) {
        chat.name = "Избранное";
        chat.avatarUrl = avatar;
        chat.userId = null;
        chat.username = "";
    }
}

export function markRead(chat) {
    const consume = chat.marked && chat.consumeReminder;
    if (!chat.unread && !consume) return false;
    if (String(chat.lastMessageId).startsWith("local-")) return false;
    if (consume) {
        chat.consumeReminder = false;
        chat.marked = false;
        inboxAction(chat, "unmark").catch(console.warn);
    }
    chat.unread = 0;
    return true;
}

let version = 0;
export async function refreshInbox(
    chats,
    userId,
    redraw,
    refreshLatest = false,
) {
    const request = ++version;
    const snapshots = chats.map((chat) => ({ chat, end: chat.lastMessageId }));
    const [prefs, latest] = await Promise.all([
        inboxIndex(),
        refreshLatest && chats.length
            ? supabase
                  .from("chats")
                  .select("id, messages(id, sender_id, content, created_at)")
                  .in(
                      "id",
                      chats.map((chat) => chat.id),
                  )
                  .order("created_at", {
                      referencedTable: "messages",
                      ascending: false,
                  })
                  .order("id", {
                      referencedTable: "messages",
                      ascending: false,
                  })
                  .limit(1, { referencedTable: "messages" })
            : null,
    ]);
    if (request !== version) return;
    const previews = new Map(
        latest?.data?.map((row) => [row.id, row.messages[0]]),
    );
    for (const { chat, end } of snapshots) {
        const row = prefs.get(chat.id);
        if (!row) continue;
        const unread = chat.unread;
        if (chat.cleared !== row.cleared && row.cleared) {
            chat.needsSync = true;
            chat.messages = chat.messages.filter(
                (m) =>
                    m.pending ||
                    Date.parse(m.createdAt) > Date.parse(row.cleared),
            );
            if (!previews.has(chat.id)) setPreview(chat, chat.messages.at(-1));
        }
        applyPreferences(chat, row);
        if (end !== chat.lastMessageId) chat.unread = unread;
        else if (previews.has(chat.id) && !String(end).startsWith("local-"))
            applyLatest(chat, previews.get(chat.id));
    }
    redraw();
}
