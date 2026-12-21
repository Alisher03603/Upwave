
import { supabase } from "./supabase.js";

/*
   Подписка на новые сообщения.
   Получает INSERT-события из таблицы messages.
*/

export function subscribeToMessages(onMessage, onStatusChange = () => {}) {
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

    return function unsubscribe() {
        supabase.removeChannel(channel);
    };
}
