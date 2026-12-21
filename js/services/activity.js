import { supabase } from "./supabase.js";

let stop;

export function trackActivity(userId) {
    stop?.();
    if (!userId) return;
    const tab = crypto.randomUUID?.() || Array.from(crypto.getRandomValues(new Uint8Array(16)),
        byte => byte.toString(16).padStart(2, "0")).join("");
    let stopped = false;
    let visible = false;
    let timer;
    let pending = Promise.resolve();

    function send(value) {
        pending = pending.then(async () => {
            if (stopped || !navigator.onLine) return;
            const { error } = await supabase.rpc("upwave_heartbeat", {
                p_tab: tab, p_visible: value
            });
            if (error?.code === "PGRST202") stopTracking();
        }).catch(() => {}); // После обрыва статус истечёт на сервере.
    }

    function update(event) {
        clearInterval(timer);
        const next = !document.hidden && navigator.onLine && event?.type !== "pagehide";
        if (next || visible) send(next);
        visible = next;
        if (visible) timer = setInterval(() => send(true), 30000);
    }

    const events = ["online", "offline", "pagehide", "pageshow"];
    function stopTracking() {
        stopped = true;
        clearInterval(timer);
        document.removeEventListener("visibilitychange", update);
        events.forEach(name => window.removeEventListener(name, update));
    }
    stop = stopTracking;
    document.addEventListener("visibilitychange", update);
    events.forEach(name => window.addEventListener(name, update));
    update();
}

export function watchActivity(userId, badge) {
    let version = 0;
    async function refresh() {
        const request = ++version;
        if (document.hidden) return;
        let status;
        if (navigator.onLine) {
            try {
                const { data } = await supabase.rpc("upwave_status", { p_user: userId });
                status = data?.[0];
            } catch {
                // Не показываем старый статус при потере соединения.
            }
        }
        if (request !== version) return;
        badge.classList.toggle("online", status?.online === true);
        badge.removeAttribute("title");
        if (status?.online) {
            badge.textContent = "в сети";
        } else if (status?.last_seen) {
            const date = new Date(status.last_seen);
            const time = date.toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" });
            const day = date.toDateString() === new Date().toDateString()
                ? "" : date.toLocaleDateString("ru-RU", { day: "2-digit", month: "2-digit" }) + " ";
            badge.textContent = day + time;
            badge.title = "Последняя активность " + date.toLocaleString("ru-RU");
        } else {
            badge.textContent = "нет данных";
        }
        badge.setAttribute("aria-label", badge.title || badge.textContent);
    }
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("online", refresh);
    window.addEventListener("offline", refresh);
    const timer = setInterval(refresh, 15000);
    refresh();
    return () => {
        version++;
        clearInterval(timer);
        document.removeEventListener("visibilitychange", refresh);
        window.removeEventListener("online", refresh);
        window.removeEventListener("offline", refresh);
    };
}
