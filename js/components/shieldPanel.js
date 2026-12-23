import { supabase } from "../services/supabase.js";

let ownerId = null;
let cleanup;

const formatBytes = value => {
    if (!Number.isFinite(value)) return "—";
    const units = ["Б", "КБ", "МБ", "ГБ"];
    let n = value, i = 0;
    while (n >= 1024 && i < units.length - 1) { n /= 1024; i++; }
    return `${n.toFixed(i ? 1 : 0)} ${units[i]}`;
};

export function updateShieldPanel(user) {
    const next = user?.role === "owner" ? user.id : null;
    if (next === ownerId) return;
    cleanup?.();
    cleanup = null;
    ownerId = next;
    if (!ownerId) return;

    const button = document.createElement("button");
    button.className = "menu-item";
    button.type = "button";
    button.textContent = "Upwave Shield";
    const dialog = document.createElement("dialog");
    dialog.className = "shield-panel";
    dialog.innerHTML = `<form method="dialog" class="shield-card">
        <header><div><p class="shield-kicker">Стабильность и защита</p><h2>Upwave Shield</h2></div><button class="icon-button" aria-label="Закрыть">×</button></header>
        <div class="shield-status" id="shieldStatus">Загрузка показателей…</div>
        <div class="shield-metrics" id="shieldMetrics"></div>
        <section><h3>Ограничения</h3><div class="shield-settings"><label>Сообщений в минуту<input id="shieldMessageLimit" type="number" min="3" max="100"></label><label>Поисковых запросов в минуту<input id="shieldSearchLimit" type="number" min="5" max="200"></label><button id="shieldSave" type="button">Сохранить</button></div></section>
        <section><h3>Последние нарушения</h3><div class="shield-events" id="shieldEvents">Загрузка…</div></section>
    </form>`;
    document.getElementById("inviteManagerButton")?.after(button);
    document.body.append(dialog);
    const status = dialog.querySelector("#shieldStatus");
    const metrics = dialog.querySelector("#shieldMetrics");
    const events = dialog.querySelector("#shieldEvents");
    const messageLimit = dialog.querySelector("#shieldMessageLimit");
    const searchLimit = dialog.querySelector("#shieldSearchLimit");
    const save = dialog.querySelector("#shieldSave");

    async function load() {
        status.textContent = "Загрузка показателей…";
        const [metric, recent, config] = await Promise.all([
            supabase.rpc("upwave_shield_metrics"),
            supabase.rpc("upwave_shield_recent_events", { p_limit: 30 }),
            supabase.rpc("upwave_shield_config")
        ]);
        if (metric.error) { status.textContent = "Не удалось загрузить показатели."; return; }
        const m = metric.data || {};
        status.textContent = `Режим: ${m.mode === "normal" ? "обычный" : m.mode === "guarded" ? "бережный" : m.mode === "strict" ? "строгий" : "критический"}`;
        metrics.innerHTML = "";
        for (const [name, used, limit, percent] of [["База данных",m.databaseBytes,m.databaseLimitBytes,m.databasePercent],["Хранилище",m.storageBytes,m.storageLimitBytes,m.storagePercent]]) {
            const item = document.createElement("article");
            const measured = percent != null;
            item.innerHTML = `<b>${name}</b><span>${formatBytes(used)} из ${formatBytes(limit)}</span>${measured ? `<progress max="100" value="${Math.min(100,percent)}"></progress><small>${percent}%</small>` : `<small>нет данных</small>`}`;
            metrics.append(item);
        }
        const rows = recent.data || [];
        events.textContent = rows.length ? rows.map(e => `${new Date(e.created_at).toLocaleString("ru-RU")} · ${e.kind}`).join("\n") : "Нарушений пока нет.";
        messageLimit.value = config.data?.message_limit ?? "";
        searchLimit.value = config.data?.search_limit ?? "";
    }
    save.addEventListener("click", async () => {
        save.disabled = true;
        await supabase.rpc("upwave_shield_update_settings", { p_values: {
            message_limit: Number(messageLimit.value), search_limit: Number(searchLimit.value)
        }});
        save.disabled = false;
        load();
    });
    button.addEventListener("click", () => { dialog.showModal(); load(); });
    cleanup = () => { button.remove(); dialog.remove(); };
}
