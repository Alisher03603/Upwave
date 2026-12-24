import { supabase } from "../services/supabase.js";

// Запрашиваем только видимые личные чаты. Кэш живёт в пределах одной сессии.
const visible = new Set();
const cache = new Map();
const pending = new Set();
let observer, viewer, generation = 0, timer;

function paint(portrait, online) {
    let dot = portrait.querySelector(".chat-online");
    if (!online) return dot?.remove();
    if (dot) return;
    dot = document.createElement("span");
    dot.className = "chat-online";
    dot.setAttribute("role", "img");
    dot.setAttribute("aria-label", "В сети");
    dot.title = "В сети";
    portrait.append(dot);
}

async function readStatus(id, version) {
    pending.add(id);
    let online = false;
    try {
        const { data, error } = await supabase.rpc("upwave_status", { p_user: id });
        online = !error && data?.[0]?.online === true;
    } catch {
        // При сбое не выводим предположительный статус.
    }
    if (version !== generation) return;
    pending.delete(id);
    cache.set(id, { online, until: Date.now() + 45000 });
    refresh();
}

function refresh() {
    clearTimeout(timer);
    if (!viewer || document.hidden || !navigator.onLine || !visible.size) return;
    const now = Date.now();
    let delay = 45000;
    for (const [id, entry] of cache) if (entry.until <= now) cache.delete(id);
    for (const portrait of visible) {
        const id = portrait.dataset.peer;
        const entry = cache.get(id);
        paint(portrait, entry?.online);
        if (entry) delay = Math.min(delay, entry.until - now);
        else if (!pending.has(id) && pending.size < 3) void readStatus(id, generation);
    }
    timer = setTimeout(refresh, delay);
}

function invalidate() {
    generation++;
    pending.clear();
    cache.clear();
    for (const portrait of visible) paint(portrait, false);
    refresh();
}

export function resetInboxActivity() {
    observer?.disconnect();
    viewer = null;
    invalidate();
    visible.clear();
}

export function observeInbox(list, viewerId) {
    if (!observer) {
        observer = new IntersectionObserver(entries => {
            for (const { target, isIntersecting } of entries) {
                if (isIntersecting && target.isConnected) visible.add(target);
                else visible.delete(target);
            }
            clearTimeout(timer);
            timer = setTimeout(refresh, 120);
        });
        window.addEventListener("offline", invalidate);
        window.addEventListener("online", refresh);
        document.addEventListener("visibilitychange", invalidate);
    }
    if (viewer !== viewerId) resetInboxActivity();
    viewer = viewerId;
    observer.disconnect();
    visible.clear();
    if (!viewer) return;
    for (const portrait of list.querySelectorAll("[data-peer]")) {
        const entry = cache.get(portrait.dataset.peer);
        if (entry?.until > Date.now()) paint(portrait, entry.online);
        observer.observe(portrait);
    }
}
