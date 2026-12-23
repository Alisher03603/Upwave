import { supabase } from "./supabase.js";

async function rpc(method, args) {
    const { data, error } = await supabase.rpc("upwave_group_" + method, args);
    if (error) throw error;
    return data;
}

export const groupAction = (id, action, args = {}) =>
    rpc("action", { p_chat: id, p_action: action, p_args: args });
export const groupSpace = (id) => rpc("space", { p_chat: id });
export const groupIndex = (known) => rpc("index", { p_known: known });
export const groupFeed = (id, kind, offset = 0, query = "") =>
    rpc("feed", { p_chat: id, p_kind: kind, p_offset: offset, p_query: query });

export function groupError(e) {
    return (
        {
            access_denied: "Нет доступа. Обновите сведения о группе.",
            invalid_name: "Введите от 2 до 80 символов.",
            invalid_ticket: "Приглашение истекло или доступ закрыт.",
            unavailable: "Группа или запись уже недоступна.",
            already_sent: "Заявка уже отправлена.",
            closed: "Приём новых участников закрыт.",
            wrong_name: "Название не совпадает.",
            image: "Нужна фотография JPG, PNG или WebP до 15 МБ. Попробуйте другой снимок."
        }[e.message] || "Не удалось выполнить действие. Проверьте подключение и повторите попытку."
    );
}

// Only re-encoded, resized thumbnails are stored. Never send the original or its metadata.
export async function groupImage(file, cover) {
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 15728640)
        throw Error("image");
    const bitmap = await createImageBitmap(file).catch(() => {
        throw Error("image");
    });
    try {
        const canvas = document.createElement("canvas");
        canvas.width = cover ? 1100 : 256;
        canvas.height = cover ? 400 : 256;
        const k = Math.max(canvas.width / bitmap.width, canvas.height / bitmap.height);
        const w = bitmap.width * k,
            h = bitmap.height * k;
        canvas.getContext("2d").drawImage(bitmap, (canvas.width - w) / 2, (canvas.height - h) / 2, w, h);
        for (const q of [0.86, 0.68, 0.45, 0.28]) {
            const src = canvas.toDataURL("image/webp", q);
            if (src.startsWith("data:image/webp;") && src.length <= (cover ? 420000 : 90000)) return src;
        }
        throw Error("image");
    } finally {
        bitmap.close();
    }
}
