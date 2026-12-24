import { signAttachment } from "../services/chatActions.js";
import { searchChatMessages } from "../services/chatService.js";

export const byId = id => document.getElementById(id);

export function el(tag, className = "", text = "") {
    const node = document.createElement(tag);
    node.className = className;
    node.textContent = text;
    return node;
}

export function button(label, onClick, className = "") {
    const node = el("button", className, label);
    node.type = "button";
    node.onclick = onClick;
    return node;
}

export function initChatSearch({ current, jump }) {
    const panel = byId("chatSearch");
    const query = byId("chatQuery");
    const results = byId("chatMatches");
    const toggle = byId("chatFind");
    let timer, version = 0;

    function close() {
        clearTimeout(timer);
        version++;
        panel.hidden = true;
        toggle.setAttribute("aria-expanded", "false");
        query.value = "";
        results.replaceChildren();
    }

    async function search(request, offset = 0) {
        const chat = current();
        const term = query.value.trim();
        if (!chat || request !== version || !term) return;
        const loading = el("p", "", "Ищем…");
        results.append(loading);
        try {
            const hits = await searchChatMessages(term, chat.id, offset);
            if (current() !== chat || request !== version) return;
            loading.remove();
            if (!hits.length) results.append(el("p", "", offset ? "Больше совпадений нет" : "Ничего не найдено"));
            for (const hit of hits) {
                const row = button("", () => {
                    close();
                    jump(chat, hit.id);
                }, "chat-hit");
                const date = new Date(hit.createdAt).toLocaleDateString("ru-RU", { day: "numeric", month: "short" });
                row.append(el("span", "", hit.text), el("small", "", date + " · " + hit.time));
                results.append(row);
            }
            if (hits.length === 50) {
                const more = button("Ещё совпадения", () => {
                    more.remove();
                    search(request, offset + 50);
                }, "chat-hit");
                results.append(more);
            }
        } catch {
            if (request === version) loading.textContent = "Не удалось выполнить поиск. Попробуйте ещё раз.";
        }
    }

    function refresh() {
        clearTimeout(timer);
        results.replaceChildren();
        const request = ++version;
        if (query.value.trim()) timer = setTimeout(() => search(request), 240);
    }

    toggle.onclick = () => {
        if (!panel.hidden) return close();
        panel.hidden = false;
        toggle.setAttribute("aria-expanded", "true");
        query.focus();
    };
    byId("closeChatSearch").onclick = close;
    query.oninput = refresh;
    panel.onkeydown = event => {
        if (event.key === "Escape") {
            close();
            toggle.focus();
        }
        if (event.key === "Enter" && event.target === query) results.querySelector("button")?.click();
    };
    return { close, refresh };
}

function poll(details, enabled, act) {
    const box = el("div", "chat-poll");
    const total = Object.values(details.votes || {}).reduce((sum, n) => sum + n, 0);
    details.options.forEach((label, index) => {
        const count = details.votes?.[index] || 0;
        const selected = details.choice === index;
        const row = button("", () => act("vote", { choice: index }), "chat-option");
        row.disabled = !enabled;
        row.setAttribute("aria-pressed", String(selected));
        row.style.setProperty("--share", (total ? count * 100 / total : 0) + "%");
        row.append(el("span", "", (selected ? "✓ " : "") + label), el("b", "", String(count)));
        box.append(row);
    });
    box.append(el("small", "", "Голосов " + total + " · " + (details.choice == null ? "Один вариант" : "Можно изменить голос")));
    return box;
}

// Не запрашиваем ссылку и метаданные ролика, пока вложение далеко от экрана.
const pendingMedia = new WeakMap();
const mediaObserver = new IntersectionObserver(entries => {
    for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        const frame = entry.target;
        mediaObserver.unobserve(frame);
        pendingMedia.get(frame)?.();
        pendingMedia.delete(frame);
    }
}, { root: byId("messagesArea"), rootMargin: "400px" });

export function forgetMedia(node) {
    node.querySelectorAll?.(".chat-media").forEach(frame => mediaObserver.unobserve(frame));
}

async function loadMedia(frame, details, view) {
    const photo = details.kind === "photo";
    frame.textContent = "Загрузка…";
    const retry = () => {
        frame.replaceChildren(button("Загрузить ещё раз", () => loadMedia(frame, details, view)));
    };
    try {
        const url = await signAttachment(details.path);
        if (!frame.isConnected) return;
        const media = el(photo ? "img" : "video");
        media.onerror = retry;
        const setRatio = () => {
            const width = photo ? media.naturalWidth : media.videoWidth;
            const height = photo ? media.naturalHeight : media.videoHeight;
            if (!width || !height) return;
            const area = byId("messagesArea");
            const atBottom = area.scrollHeight - area.clientHeight - area.scrollTop < 50;
            frame.closest(".message")?.style.setProperty("--media-ratio", String(width / height));
            if (atBottom) area.scrollTop = area.scrollHeight;
        };
        if (photo) {
            media.alt = "Фото";
            media.loading = "lazy";
            media.addEventListener("load", setRatio, { once:true });
            const open = button("", () => view(url), "chat-photo");
            open.setAttribute("aria-label", "Открыть фото");
            open.append(media);
            frame.replaceChildren(open);
        } else {
            media.controls = true;
            media.playsInline = true;
            media.preload = "metadata";
            media.addEventListener("loadedmetadata", setRatio, { once:true });
            frame.replaceChildren(media);
        }
        media.src = url;
    } catch {
        retry();
    }
}

const rendered = new WeakMap();
export function renderDetails(row, details, chat, act, view) {
    const enabled = chat.canSend !== false;
    const fingerprint = JSON.stringify([details, enabled]);
    if (rendered.get(row) === fingerprint) return;
    rendered.set(row, fingerprint);
    const bubble = row.querySelector(".message-bubble");
    const time = row.querySelector(".message-time");
    row.querySelectorAll(".chat-poll, .message-reactions, .message-check, .message-kind").forEach(item => item.remove());
    if (row.classList.contains("own")) {
        const check = el("span", "message-check", details.read ? "✓✓" : "✓");
        check.classList.toggle("read", details.read);
        check.title = !details.read ? "Не прочитано" : chat.type === "group"
            ? "Прочитал хотя бы один участник" : "Прочитано";
        check.setAttribute("aria-label", check.title);
        time.append(check);
    }
    const labels = [
        details.forwarded && "Переслано", details.pinned && "Закреплено", details.kind === "poll" && "Опрос"
    ].filter(Boolean);
    if (labels.length) bubble.before(el("small", "message-kind", labels.join(" · ")));
    if (details.kind === "poll") bubble.append(poll(details, enabled, act));
    if (details.kind === "file" && !bubble.querySelector(".chat-download")) {
        const download = button("Скачать файл", async () => {
            download.disabled = true;
            try {
                const link = el("a");
                link.href = await signAttachment(details.path,details.name || true);
                if (download.isConnected) link.click();
                download.textContent = "Скачать файл";
            } catch { download.textContent = "Повторить скачивание"; }
            finally { download.disabled = false; }
        }, "chat-download");
        bubble.append(download);
    } else if (details.kind !== "file" && details.path && !bubble.querySelector(".chat-media")) {
        const photo = details.kind === "photo";
        if (bubble.textContent === (photo ? "Фото" : "Видео")) bubble.replaceChildren();
        row.classList.add("media-message");
        if (!bubble.textContent) row.classList.add("no-caption");
        if (photo) row.classList.add("has-photo");
        const frame = el("div", "chat-media");
        bubble.prepend(frame);
        pendingMedia.set(frame, () => loadMedia(frame, details, view));
        mediaObserver.observe(frame);
    }
    if (details.reactions) {
        const reactions = el("div", "message-reactions");
        for (const [reaction, count] of Object.entries(details.reactions)) {
            const chip = button(reaction + " " + count, () => act("react", { reaction }));
            chip.setAttribute("aria-pressed", String(details.mine === reaction));
            chip.disabled = !enabled;
            reactions.append(chip);
        }
        time.before(reactions);
    }
}
