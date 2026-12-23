
import { supabase } from "./supabase.js";

/*
   Подписка на новые сообщения.
   Получает INSERT-события из таблицы messages.
*/

let sequence = 0;
export function subscribeToMessages(onMessage, onStatusChange = () => {}, onChange = () => {}, catchUp = () => {}) {
    // A retiring channel can still be leaving its topic when connectivity returns.
    const id = ++sequence;
    let connected = false;
    let stopped = false;
    let timer;
    const check = () => {
        if (!stopped && !document.hidden && navigator.onLine) catchUp();
    };
    function schedule() {
        clearTimeout(timer);
        if (stopped) return;
        timer = setTimeout(() => {
            check();
            schedule();
        }, connected ? 30000 : 2500);
    }
    function statusChanged(status) {
        if (stopped) return;
        connected = status === "SUBSCRIBED";
        schedule();
        onStatusChange(status);
    }
    document.addEventListener("visibilitychange", check);
    window.addEventListener("pageshow", check);
    schedule();
    const channel = supabase
        .channel("upwave-messages-realtime-" + id)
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
        .on("system", {}, event => {
            if (event.status === "error") statusChanged("CHANNEL_ERROR");
        })
        .subscribe(statusChanged);

    // Отдельный канал сохраняет доставку сообщений при обновлении схемы.
    const updates = supabase.channel("upwave-chat-tools-" + id)
        .on("postgres_changes", {
            event: "*", schema: "public", table: "upwave_chat_events"
        }, payload => onChange(payload.new))
        .on("postgres_changes", {
            event: "*", schema: "public", table: "upwave_inbox_events"
        }, () => onChange({kind:"inbox"}))
        .subscribe();

    return function unsubscribe() {
        supabase.removeChannel(updates);
        stopped = true;
        clearTimeout(timer);
        document.removeEventListener("visibilitychange", check);
        window.removeEventListener("pageshow", check);
        supabase.removeChannel(channel);
    };
}
