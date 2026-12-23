import { supabase } from "./supabase.js";

const bucket = () => supabase.storage.from("upwave-chat");
const formats = new Map([
    ["image/jpeg", "jpg"], ["image/png", "png"], ["image/webp", "webp"],
    ["video/mp4", "mp4"], ["video/webm", "webm"], ["video/quicktime", "mov"],
    ["text/plain","txt"], ["application/pdf","pdf"], ["application/zip","zip"], ["application/x-zip-compressed","zip"]
]);

export const acceptedFiles = [...formats.keys()].join(",");

export function checkFile(file) {
    if (!formats.has(file.type)) return "Поддерживаются JPG, PNG, WebP, MP4, WebM, MOV, PDF, TXT и ZIP.";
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

    // Медиа, опросы и пересылки создаются серверной RPC-функцией.
    // Если она вернула новое сообщение, запускаем тот же push-процесс.
    if (data?.message?.id) {
        try {
            const { error: pushError } = await supabase.functions.invoke("upwave-notifications", {
                body: { action: "send", messageId: String(data.message.id) }
            });
            if (pushError) console.warn("Не удалось отправить push-уведомление:", pushError);
        } catch (pushError) {
            console.warn("Ошибка push-уведомления:", pushError);
        }
    }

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
    const kind = file.type.startsWith("image/") ? "photo" : file.type.startsWith("video/") ? "video" : "file";
    const { error } = await bucket().upload(path, file, { contentType: file.type, upsert: false });
    if (error) throw error;
    try {
        return await chatAction(chatId, kind === "file" ? "file" : "media", { kind, path, text, name:file.name });
    } catch (error) {
        await bucket().remove([path]).catch(() => {});
        throw error;
    }
}

export async function signAttachment(path,download=false) {
    const { data, error } = await bucket().createSignedUrl(path, 600, download ? {download} : {});
    if (error) throw error;
    return data.signedUrl;
}