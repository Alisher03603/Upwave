import { supabase } from "./supabase.js";

const bucket = () => supabase.storage.from("upwave-chat");
const formats = new Map([
    ["image/jpeg", "jpg"], ["image/png", "png"], ["image/webp", "webp"],
    ["video/mp4", "mp4"], ["video/webm", "webm"], ["video/quicktime", "mov"]
]);

export const acceptedFiles = [...formats.keys()].join(",");

export function checkFile(file) {
    if (!formats.has(file.type)) return "Поддерживаются JPG, PNG, WebP, MP4, WebM и MOV.";
    if (!file.size || file.size > 25 * 1024 * 1024) return "Выберите непустой файл до 25 МБ.";
    return "";
}

export async function chatSnapshot(chatId, ids) {
    const { data, error } = await supabase.rpc("upwave_chat_snapshot", {
        p_chat: chatId, p_ids: ids
    });
    if (error) throw error;
    return data;
}

export async function chatAction(chatId, action, args = {}) {
    const { data, error } = await supabase.rpc("upwave_chat_action", {
        p_chat: chatId, p_action: action, p_args: args
    });
    if (error) throw error;
    // Storage разрешает удалять только свои файлы без ссылок в других чатах.
    if (action === "delete" && data.path) {
        bucket().remove([data.path]).catch(() => {});
    }
    return data;
}

export async function sendFile(chatId, userId, file, text) {
    const reason = checkFile(file);
    if (reason) throw new Error(reason);
    const path = [userId, chatId, crypto.randomUUID() + "." + formats.get(file.type)].join("/");
    const kind = file.type.startsWith("image/") ? "photo" : "video";
    const { error } = await bucket().upload(path, file, { contentType: file.type, upsert: false });
    if (error) throw error;
    try {
        return await chatAction(chatId, "media", { kind, path, text });
    } catch (error) {
        await bucket().remove([path]).catch(() => {});
        throw error;
    }
}

export async function signAttachment(path) {
    const { data, error } = await bucket().createSignedUrl(path, 3600);
    if (error) throw error;
    return data.signedUrl;
}
