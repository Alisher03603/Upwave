
import { supabase } from "./supabase.js";

/*
   Подписка на новые сообщения.
   Получает INSERT-события из таблицы messages.
*/

export function subscribeToMessages(onMessage, onStatusChange = () => {}, onChange = () => {}) {
    const channel = supabase
        .channel("upwave-messages-realtime")
        .on(
            "postgres_changes",
            {
                event: "INSERT",
                schema: "public",
                table: "messages"
            },
            payload => {
                onMessage(payload.new);
            }
        )
        .subscribe(status => {
            onStatusChange(status);
        });

    // Отдельный канал сохраняет доставку сообщений при обновлении схемы.
    const updates = supabase.channel("upwave-chat-tools")
        .on("postgres_changes", {
            event: "*", schema: "public", table: "upwave_chat_events"
        }, payload => onChange(payload.new))
        .subscribe();

    return function unsubscribe() {
        supabase.removeChannel(updates);
        supabase.removeChannel(channel);
    };
}
