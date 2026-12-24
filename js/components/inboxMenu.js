import { button, byId, el } from "./chatDetails.js";
import { groupAction, groupError } from "../services/groups.js";
import { inboxAction, savedItems } from "../services/inbox.js";

const paths = {
    pin: "m14 3 7 7-3 1-4 5v4L4 10h4l5-4z M9 15l-6 6",
    up: "M12 20V4m-7 7 7-7 7 7",
    down: "M12 4v16m-7-7 7 7 7-7",
    quiet: "M3 3l18 18M6 7q-1 1-1 6l-2 4h13M9 4q10-4 10 9M10 20q2 2 4 0",
    read: "m3 12 5 5L20 5M13 17l2 2 7-8",
    unread: "M3 5h10M3 5v14h18V11M3 6l9 7 4-3M21 5a2 2 0 1 1-4 0 2 2 0 1 1 4 0",
    archive: "M3 4h18v5H3zM5 9v11h14V9M10 13h4",
    clear: "M3 10a9 9 0 1 1 1 7M3 4v6h6M12 7v5l3 2",
    remove: "M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7",
    leave: "M11 4H4v16h7M10 12h11m-5-5 5 5-5 5",
    saved: "M6 3h12v18l-6-4-6 4z",
    channel: "M3 10v5h5l12 5V4L8 10zM8 15l2 6H6l-2-6",
    close: "M6 6l12 12M6 18 18 6",
    time: "M12 7v5l3 2M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0",
};
export function symbol(key, label = "") {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    const path = document.createElementNS(svg.namespaceURI, "path");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.classList.add("ib-icon");
    if (label) svg.setAttribute("aria-label", label);
    else svg.setAttribute("aria-hidden", "true");
    path.setAttribute("d", paths[key]);
    svg.append(path);
    return svg;
}
export const quiet = (c) => Date.parse(c.quietUntil) > Date.now();
const filters = {
    all: "Все",
    direct: "Чаты",
    group: "Группы",
    channel: "Каналы",
};
const category = (c) => (c.channel ? "channel" : c.type);
const count = (n) => (n > 99 ? "99+" : String(n));
export function initInboxMenu(api) {
    const tabs = byId("inboxTabs"),
        list = byId("chatList");
    const dialog = el("dialog", "ib-dialog"),
        panel = el("div", "ib-panel"),
        error = el("p", "ib-error");
    error.setAttribute("role", "alert");
    document.body.append(dialog);
    dialog.append(panel, error);
    let archive = false,
        pending = null,
        busy = false,
        hold,
        origin,
        ignoreUntil = 0,
        context,
        owner;
    function reset() {
        dialog.close();
        context = null;
        panel.replaceChildren();
        archive = false;
        pending = null;
        clearTimeout(hold);
    }
    function position() {
        if (!dialog.open || dialog.classList.contains("collection")) return;
        dialog.style.left =
            Math.max(
                8,
                Math.min(origin.x, innerWidth - dialog.offsetWidth - 8),
            ) + "px";
        dialog.style.top =
            Math.max(
                8,
                Math.min(origin.y, innerHeight - dialog.offsetHeight - 8),
            ) + "px";
    }
    new ResizeObserver(position).observe(dialog);
    window.addEventListener("resize", position);
    dialog.addEventListener("close", () => {
        if (!dialog.open) {
            panel.replaceChildren();
            context = null;
        }
    });
    dialog.onclick = (e) => {
        if (e.target === dialog && !busy) dialog.close();
    };
    dialog.oncancel = (e) => {
        if (busy) e.preventDefault();
    };
    function start(c, collection = false) {
        context = c;
        dialog.classList.toggle("collection", collection);
        error.textContent = "";
        const header = el("div", "ib-title");
        const cross = button("", () => {
            if (!busy) dialog.close();
        });
        cross.setAttribute("aria-label", "Закрыть");
        cross.append(symbol("close"));
        header.append(el("strong", "", c.name), cross);
        panel.replaceChildren(header);
        if (!dialog.open) dialog.showModal();
        position();
    }
    const archiveButton = button(
        "",
        () => {
            archive = !archive;
            api.redraw();
            list.parentElement.scrollTop = 0;
        },
        "ib-archive",
    );
    tabs.after(archiveButton);
    archiveButton.hidden = true;
    const pane = list.parentElement;
    let scrollTimer;
    pane.addEventListener("scroll", () => {
        pane.classList.add("scrolling");
        clearTimeout(scrollTimer);
        scrollTimer = setTimeout(() => pane.classList.remove("scrolling"), 950);
    }, { passive: true });

    // Размеры вкладок меняются вместе со счётчиками и шириной панели.
    function alignIndicator() {
        const active = tabs.querySelector('[aria-pressed="true"]');
        if (!active?.offsetWidth) return;
        tabs.style.setProperty("--tab-left", active.offsetLeft + "px");
        tabs.style.setProperty("--tab-width", active.offsetWidth + "px");
    }
    const tabSizes = new ResizeObserver(alignIndicator);
    const buttons = new Map();
    for (const [key, name] of Object.entries(filters)) {
        const tab = button(name, async () => {
            pane.scrollTop = 0;
            if (tab.getAttribute("aria-pressed") === "true") return;
            const saved = api.chats().find((c) => c.saved);
            if (!saved) {
                start({name:"Фильтры"}, true);
                error.textContent = "Не удалось загрузить настройки. Обновите страницу.";
                return;
            }
            const saving = Boolean(pending);
            pending = key;
            api.redraw();
            if (saving) return;
            // При быстрых переключениях сохраняем последнюю выбранную вкладку.
            while (pending) {
                const selected = pending;
                try {
                    await inboxAction(saved, "filter", selected);
                    if (owner !== saved.id) return;
                    const current = api.chats().find(c => c.id === saved.id);
                    if (current) current.folder = selected;
                } catch {
                    if (owner !== saved.id) return;
                    if (pending !== selected) continue;
                    start({ name: "Фильтры" }, true);
                    error.textContent =
                        "Не удалось сохранить раздел. Проверьте подключение.";
                }
                if (pending !== selected) continue;
                pending = null;
                api.redraw();
            }
        });
        tab.append(el("span"));
        tabs.append(tab);
        tabSizes.observe(tab);
        buttons.set(key, tab);
    }
    function filter(chats, hits) {
        const all = api.chats();
        const saved = all.find((c) => c.saved);
        if (owner !== saved?.id) {
            reset();
            owner = saved?.id;
        }
        const key = pending || saved?.folder || "all";
        const available = all.filter((c) => !c.removed || c.lastMessageId);
        const archived = available.filter((c) => c.archived);
        const scope = available.filter((c) => !!c.archived === archive);
        const matches = (c, k) => k === "all" || category(c) === k;
        for (const [k, tab] of buttons) {
            tab.setAttribute("aria-pressed", String(k === key));
            const n = scope.reduce(
                (a, c) => a + (matches(c, k) ? c.unread || 0 : 0),
                0,
            );
            const label = n ? count(n) : "";
            if (tab.lastChild.textContent !== label) tab.lastChild.textContent = label;
            tab.setAttribute("aria-label", filters[k] + (n ? ", непрочитанных сообщений " + n : ""));
        }
        alignIndicator();
        archiveButton.setAttribute("aria-pressed", String(archive));
        archiveButton.replaceChildren(
            symbol(archive ? "up" : "archive"),
            archive ? "К диалогам" : "Архив · " + archived.length,
        );
        archiveButton.hidden = !archive && !archived.length;
        const ids = new Set(
            scope.filter((c) => matches(c, key)).map((c) => c.id),
        );
        const rows = chats
            .filter((c) => ids.has(c.id))
            .sort((a, b) => (a.slot || 9) - (b.slot || 9));
        const messages = hits.filter((m) => ids.has(m.chatId));
        const empty =
            key === "channel" && !byId("searchInput").value
                ? "Здесь появятся группы, в которых отключена отправка сообщений для обычных участников."
                : archive
                  ? "В этом разделе архива нет диалогов"
                  : "Диалогов не найдено";
        return { rows, messages, empty };
    }
    async function run(c, a, v) {
        if (busy) return;
        busy = true;
        error.textContent = "";
        try {
            if (a === "leave") await groupAction(c.id, "leave");
            else {
                if(a==="quiet" && v===0 && c.alerts==="silent"){
                    await groupAction(c.id,"notify",{alerts:"all"});
                    c.alerts="all";
                }
                await inboxAction(c, a, v);
            }
            if (!api.chats().includes(c)) return;
            dialog.close();
            await api.changed(c, a);
        } catch (e) {
            error.textContent =
                e.message === "pin_limit"
                    ? "Можно закрепить до пяти диалогов."
                    : e.message === "order_changed"
                      ? "Порядок изменился на другом устройстве."
                      : a === "leave" && e.message === "access_denied"
                        ? "Перед выходом передайте владение группой."
                        : groupError(e);
        } finally {
            busy = false;
        }
    }
    function row(icon, title, action, danger = false) {
        const b = button(
            title,
            () => {
                if (!busy) action();
            },
            "ib-option" + (danger ? " risk" : ""),
        );
        b.prepend(symbol(icon));
        panel.append(b);
        return b;
    }
    function menu(c, x, y) {
        origin = { x, y };
        start(c);
        const act = (k, title, a = k) => row(k, title, () => run(c, a));
        if (c.saved) row("saved", "Мои материалы", () => collection(c));
        if (!c.archived)
            act(
                "pin",
                c.slot ? "Открепить" : "Закрепить",
                c.slot ? "unpin" : "pin",
            );
        if (c.slot) {
            if (api.chats().some((i) => i.slot && i.slot < c.slot))
                act("up", "Поднять выше");
            if (api.chats().some((i) => i.slot > c.slot))
                act("down", "Опустить ниже");
        }
        if (!c.saved)
            row(
                "quiet",
                quiet(c) || c.alerts==="silent" ? "Уведомления отключены" : "Отключить уведомления",
                () => {
                    start(c);
                    if (quiet(c) || c.alerts==="silent") {
                        if (quiet(c) && !c.quietUntil.startsWith("9999"))
                            panel.append(
                                el(
                                    "p",
                                    "",
                                    "Без звука до " +
                                        new Date(c.quietUntil).toLocaleString(
                                            "ru",
                                        ),
                                ),
                            );
                        row("quiet", "Включить уведомления", () =>
                            run(c, "quiet", 0),
                        );
                    }
                    for (const [n, t] of [
                        [60, "На час"],
                        [480, "На 8 часов"],
                        [1440, "На сутки"],
                        [10080, "На неделю"],
                        ["forever", "Бессрочно"],
                    ])
                        row("time", t, () => run(c, "quiet", n));
                },
            );
        if (c.unread || c.marked) act("read", "Отметить прочитанным");
        else act("unread", "Отметить непрочитанным");
        act(
            "archive",
            c.archived ? "Вернуть из архива" : "Архивировать",
            c.archived ? "restore" : "archive",
        );
        function confirm(a, title, description) {
            row(
                a,
                title,
                () => {
                    start(c);
                    panel.append(el("p", "", description));
                    row(a, title, () => run(c, a), true);
                    row("close", "Отмена", () => dialog.close());
                },
                true,
            );
        }
        confirm(
            "clear",
            "Очистить для себя",
            "Все прежние сообщения и вложения исчезнут только у вас. Это нельзя отменить.",
        );
        if (c.type === "group")
            confirm(
                "leave",
                c.channel ? "Покинуть канал" : "Покинуть группу",
                "Доступ к переписке будет закрыт. Для возвращения может понадобиться приглашение.",
            );
        else if (!c.saved)
            confirm(
                "remove",
                "Удалить диалог",
                "История исчезнет только у вас без возможности восстановления. Новое сообщение вернёт диалог в список.",
            );
    }
    function collection(c) {
        start(c, true);
        const search = el("input");
        search.type = "search";
        search.placeholder = "Поиск в избранном";
        search.setAttribute("aria-label", search.placeholder);
        const kinds = el("div", "ib-kinds"),
            results = el("div", "ib-results");
        const compact = button(
            "",
            async () => {
                compact.disabled = true;
                try {
                    await inboxAction(c, "compact", !c.compact);
                    c.compact = !results.classList.contains("dense");
                    density();
                } catch {
                    error.textContent = "Не удалось изменить вид";
                } finally {
                    compact.disabled = false;
                }
            },
            "ib-density",
        );
        function density() {
            results.classList.toggle("dense", !!c.compact);
            compact.textContent = c.compact
                ? "Показать даты"
                : "Компактный вид";
        }
        density();
        panel.append(search, kinds, results, compact);
        let kind = "all",
            version = 0,
            timer;
        async function load(offset = 0) {
            const id = ++version;
            clearTimeout(timer);
            error.textContent = "";
            if (!offset) results.replaceChildren();
            results.querySelector(".more")?.remove();
            try {
                const data = await savedItems(
                    kind,
                    search.value.trim(),
                    offset,
                );
                if (id !== version) return;
                if (!offset && !data.length)
                    results.append(el("p", "", "Нет материалов"));
                for (const m of data.slice(0, 30)) {
                    const b = button("", () => {
                        dialog.close();
                        api.jump(c, m.id);
                    });
                    b.append(
                        el("span", "", m.content),
                        el(
                            "small",
                            "",
                            new Date(m.created_at).toLocaleDateString("ru"),
                        ),
                    );
                    results.append(b);
                }
                if (data.length > 30)
                    results.append(
                        button("Показать ещё", () => load(offset + 30), "more"),
                    );
            } catch {
                if (id === version)
                    results.append(
                        button(
                            "Повторить загрузку",
                            () => load(offset),
                            "more",
                        ),
                    );
            }
        }
        for (const [k, label] of Object.entries({
            all: "Все",
            notes: "Заметки",
            media: "Медиа",
            files: "Файлы",
            links: "Ссылки",
            pins: "Закреплено",
            shared: "Переслано",
        })) {
            const b = button(label, () => {
                kind = k;
                for (const child of kinds.children)
                    child.setAttribute("aria-pressed", String(child === b));
                load();
            });
            b.setAttribute("aria-pressed", String(k === kind));
            kinds.append(b);
        }
        search.oninput = () => {
            version++;
            clearTimeout(timer);
            timer = setTimeout(() => load(), 220);
        };
        load();
    }
    function target(e) {
        const id = e.target.closest(".chat-item")?.dataset.id;
        return api.chats().find((c) => c.id === id);
    }
    list.addEventListener("keydown", e => {
        if (e.key !== "ContextMenu" && !(e.shiftKey && e.key === "F10")) return;
        const c = target(e);
        if (!c) return;
        e.preventDefault();
        const box = e.target.getBoundingClientRect();
        menu(c, box.left + 36, box.top + 20);
    });
    list.oncontextmenu = (e) => {
        const c = target(e);
        if (!c) return;
        e.preventDefault();
        clearTimeout(hold);
        if (!dialog.open) menu(c, e.clientX, e.clientY);
    };
    list.onpointerdown = (e) => {
        clearTimeout(hold);
        const c = target(e);
        if (!c || e.pointerType === "mouse" || !e.isPrimary) return;
        const { clientX: x, clientY: y } = e;
        origin = { x, y };
        hold = setTimeout(() => {
            if (api.chats().includes(c)) {
                ignoreUntil = Date.now() + 750;
                menu(c, x, y);
            }
        }, 480);
    };
    list.onpointermove = (e) => {
        if (
            origin &&
            Math.hypot(e.clientX - origin.x, e.clientY - origin.y) > 9
        )
            clearTimeout(hold);
    };
    for (const name of ["pointerup", "pointercancel", "scroll"])
        document.addEventListener(name, () => clearTimeout(hold), true);
    list.addEventListener(
        "click",
        (e) => {
            if (Date.now() < ignoreUntil) {
                e.preventDefault();
                e.stopImmediatePropagation();
            }
        },
        true,
    );
    return {
        filter,
        collection,
        reset,
        closeMissing() {
            if (context?.id && !api.chats().includes(context)) dialog.close();
        },
    };
}
