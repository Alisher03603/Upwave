import { inboxAction } from "../services/inbox.js";
import { groupAction, groupSpace, groupFeed, groupError, groupImage } from "../services/groups.js";
import { signAttachment } from "../services/chatActions.js";
import { el, button, byId } from "./chatDetails.js";
import { openUserProfile } from "../pages/profile.js";

const roles = { owner: "Владелец", admin: "Администратор", moderator: "Модератор", member: "Участник" };
const rights = {
    send: "Сообщения",
    media: "Файлы и медиа",
    poll: "Создание опросов",
    pin: "Закрепление",
    invite: "Ссылки-приглашения",
    review: "Приём заявок",
    moderate: "Модерация",
    edit: "Оформление и правила",
    log: "Чтение журнала"
};
const access = { approval: "По заявке", link: "По ссылке", closed: "Закрыта" };
const colors = { apricot: "Медь", lagoon: "Лагуна", mint: "Мята", sky: "Небо", iris: "Ирис" };
const events = {
    create: "Группа создана",
    join: "Вступление в группу",
    request: "Новая заявка",
    approve: "Заявка принята",
    reject: "Заявка отклонена",
    access: "Обновлены права и доступ",
    role: "Изменена роль",
    transfer: "Переданы права владельца",
    leave: "Выход из группы",
    ban: "Блокировка",
    unban: "Блокировка снята",
    kick: "Исключение",
    mute: "Изменён режим тишины",
    restrict: "Обновлены ограничения",
    edit: "Обновлено описание группы",
    pin: "Сообщение закреплено",
    unpin: "Сообщение откреплено",
    remove_message: "Сообщение удалено",
    ticket: "Создано приглашение",
    revoke: "Приглашение отозвано"
};
const paths = {
    pulse: "M2 12h5l3-8 4 16 3-8h5",
    people: "M15 21v-2a6 6 0 0 0-12 0v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8M16 4a4 4 0 0 1 0 7m1 3q5 1 5 7",
    library: "M3 6a2 2 0 0 1 2-2h5l3 3h6a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM3 10h18",
    entry: "M9 15l6-6m-4-2 2-2a5 5 0 0 1 7 7l-2 2m-5 3-2 2a5 5 0 0 1-7-7l2-2",
    settings: "M3 7h6m4 0h8M3 17h10m4 0h4M9 4v6m8 4v6",
    journal: "M4 5v5h5M4 10a9 9 0 1 1 1 7M12 7v5l3 2",
    close: "M6 6l12 12M18 6 6 18",
    back: "M20 12H4m7-7-7 7 7 7",
    next: "m9 6 6 6-6 6",
    refresh: "M4 10a8 8 0 1 1 1 7M4 4v6h6",
    plus: "M12 4v16M4 12h16",
    camera: "M3 7h4l2-3h6l2 3h4v13H3zM16 13a4 4 0 1 1-8 0 4 4 0 1 1 8 0"
};
function icon(name) {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("aria-hidden", "true");
    const path = document.createElementNS(svg.namespaceURI, "path");
    path.setAttribute("d", paths[name]);
    svg.append(path);
    return svg;
}
const box = (cls, ...nodes) => {
    const n = el("div", cls);
    n.append(...nodes);
    return n;
};
const hint = (text) => el("p", "gs-hint", text);
const title = (text) => el("h3", "", text);
const stack = (a, b) => box("gs-stack", el("strong", "", a), el("small", "", b));
const date = (d) =>
    new Date(d).toLocaleString("ru", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const field = (text, value = "", limit = 80) => {
    const n = el(limit > 180 ? "textarea" : "input");
    n.placeholder = text;
    n.setAttribute("aria-label", text);
    n.value = value || "";
    n.maxLength = limit;
    return n;
};
function label(text, node) {
    const l = el("label", "gs-field", text);
    l.append(node);
    return l;
}
function select(map, value) {
    const n = el("select");
    for (const [k, v] of Object.entries(map)) n.add(new Option(v, k, false, k === value));
    return n;
}
function avatar(name, src) {
    const n = el("span", "gs-avatar", Array.from(name || "?")[0].toUpperCase());
    if (src) {
        const img = el("img");
        img.alt = "";
        img.src = src;
        img.onerror = () => img.remove();
        n.append(img);
    }
    return n;
}
function row(a, b, fn, cls = "") {
    const n = button("", fn, "gs-row " + cls);
    n.append(stack(a, b), icon("next"));
    return n;
}
function toggle(text, checked) {
    const input = el("input");
    input.type = "checkbox";
    input.checked = checked;
    const l = el("label", "gs-toggle", text);
    l.append(input);
    return l;
}
function detail(e) {
    if (e.event === "role") return roles[e.detail];
    if (e.event === "access") return access[e.detail];
    if (e.event === "mute") return +e.detail ? e.detail + " ч" : "Снят";
    if (e.event === "restrict")
        return (
            e.detail
                ?.split(",")
                .map((k) => rights[k])
                .join(", ") || "Сняты"
        );
    return e.detail;
}

export function initGroups(api) {
    const dialog = byId("groupSpace");
    const body = byId("gsBody"),
        nav = byId("gsNav"),
        heading = byId("gsTitle"),
        status = byId("gsStatus");
    const back = byId("gsBack");
    let chat,
        data,
        self,
        tab,
        version = 0,
        busy = false,
        previous,
        session;
    const can = (k) => data.rights.includes(k);
    const active = (v) => v === version && dialog.open && session === api.user();
    const action = (kind, args) => groupAction(chat?.id || null, kind, args);
    function notice(text, error = false) {
        status.classList.toggle("error", error);
        status.textContent = text;
        status.hidden = !text;
    }
    function wait(on) {
        busy = on;
        body.inert = nav.inert = on;
        back.disabled = on;
        byId("gsClose").disabled = byId("gsRefresh").disabled = on;
        dialog.setAttribute("aria-busy", String(on));
    }
    async function run(task) {
        if (busy) return;
        const v = version;
        wait(true);
        notice("");
        try {
            await task();
        } catch (e) {
            if (active(v)) notice(groupError(e), true);
        } finally {
            if (session === api.user()) wait(false);
        }
    }
    function close() {
        version++;
        previous = null;
        dialog.close();
        body.replaceChildren();
        nav.replaceChildren();
        chat = data = self = null;
        session = null;
        wait(false);
    }
    function page(name, goBack) {
        previous = goBack;
        back.hidden = !goBack;
        byId("gsRefresh").hidden = !!goBack || !chat;
        heading.textContent = name;
        body.replaceChildren();
        body.scrollTop = 0;
        notice("");
        return ++version;
    }
    function open(part) {
        session = api.user();
        dialog.classList.toggle("gs-mini", part);
        if (!dialog.open) dialog.showModal();
    }
    function confirm(name, description, fn, required) {
        const restore = previous;
        const content = [...body.childNodes],
            oldTitle = heading.textContent;
        const cancel = () => {
            page(oldTitle, restore);
            body.append(...content);
        };
        page(name, cancel);
        const input = field("Название группы", "", Math.max(80, required?.length || 0));
        const submit = button(name, () => run(fn), "gs-danger gs-solid");
        body.append(hint(description));
        if (required) {
            submit.disabled = true;
            input.oninput = () => (submit.disabled = input.value !== required);
            body.append(label("Введите «" + required + "»", input));
        }
        body.append(box("gs-actions", button("Отмена", cancel), submit));
    }
    function launch(join, code = "") {
        if (!api.user()) return;
        chat = null;
        open(true);
        page(join ? "Вступить в группу" : "Новая группа");
        const input = field(join ? "Ссылка или код" : "Название группы", code, join ? 512 : 80);
        const form = el("form", "gs-form");
        const submit = el("button", "gs-primary", join ? "Продолжить" : "Создать группу");
        form.append(
            label(join ? "Приглашение" : "Название", input),
            hint(
                join
                    ? "По правилам группы вы вступите сразу или отправите заявку."
                    : "Вы станете владельцем. Участников можно пригласить по ссылке после создания."
            ),
            submit
        );
        form.onsubmit = (e) => {
            e.preventDefault();
            const value = input.value.trim();
            const token = value.split("#join=").at(-1);
            if (join && !/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(token))
                return notice("Проверьте приглашение.", true);
            if (!join && value.length < 2)
                return notice("Название должно содержать хотя бы два символа.", true);
            run(async () => {
                const v = version;
                const result = await action(join ? "join" : "create", join ? { token } : { name: value });
                if (!active(v)) return;
                if (result.pending) {
                    page("Заявка отправлена");
                    body.append(
                        hint("Когда заявку одобрят, группа появится в списке чатов."),
                        button("Готово", close, "gs-primary")
                    );
                } else {
                    await api.created(result, () => active(v));
                    if (!active(v)) return;
                    close();
                    if (!join) show(api.current(), "entry");
                }
            });
        };
        body.append(form);
        input.focus();
    }
    function fromLink() {
        if (
            !api.user() ||
            document.getElementById("app").hidden ||
            !location.hash.startsWith("#join=") ||
            dialog.open
        )
            return;
        const code = location.hash.slice(6);
        history.replaceState(history.state, "", location.pathname + location.search);
        launch(true, code);
    }
    function show(group, start = "pulse") {
        if (!group || group.type !== "group") return;
        nav.replaceChildren();
        chat = group;
        open(false);
        load(start);
    }
    async function load(key = tab, message = "") {
        const v = page("Группа");
        body.append(hint("Загружаем группу…"));
        try {
            const d = await groupSpace(chat.id);
            if (!active(v)) return;
            data = d;
            self = d.members.find((m) => m.id === session.id);
            const tabs = { pulse: "Обзор", people: "Участники", library: "Материалы" };
            if (can("invite") || can("review") || can("moderate")) tabs.entry = "Доступ";
            tabs.settings = "Настройки";
            if (can("log")) tabs.journal = "Журнал";
            dialog.dataset.tone = d.accent;
            nav.replaceChildren(box("gs-brand", avatar(d.name, d.avatar), stack(d.name, roles[self.role])));
            for (const [k, name] of Object.entries(tabs)) {
                const item = button("", () => go(k), "gs-tab");
                item.setAttribute("aria-label", name);
                item.append(
                    el("span", "gs-wide", name),
                    el("span", "gs-short", { people: "Люди", library: "Медиа", settings: "Опции" }[k] || name)
                );
                item.dataset.key = k;
                item.prepend(icon(k));
                if (k === "entry" && d.requests?.length) item.append(el("b", "", d.requests.length));
                nav.append(item);
            }
            go(tabs[key] ? key : "pulse");
            if (message) notice(message);
        } catch (e) {
            if (!active(v)) return;
            body.replaceChildren(
                hint(groupError(e)),
                button("Повторить", () => load(key), "gs-primary")
            );
        }
    }
    function go(key) {
        tab = key;
        for (const b of nav.querySelectorAll("button"))
            b.setAttribute("aria-current", String(key === b.dataset.key));
        ({ pulse, people, library, entry, settings, journal })[key]();
        nav.querySelector('[aria-current="true"]')?.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
    function save(kind, args, next = tab, message = "Сохранено") {
        return async () => {
            const v = version;
            await action(kind, args);
            if (!active(v)) return;
            api.sync();
            await load(next, message);
        };
    }
    function messageRow(x) {
        const info = [
            x.author,
            date(x.created),
            x.kind === "poll" ? "Голосов · " + x.votes : null,
            x.reactions ? "Реакций · " + x.reactions : null
        ].filter(Boolean);
        return row(
            x.text,
            info.join("  ·  "),
            () => {
                const target = chat;
                close();
                api.jump(target, x.id);
            },
            "gs-message"
        );
    }
    async function pulse() {
        const v = page("Обзор группы");
        const hero = box("gs-hero");
        if (data.cover) {
            const cover = el("img", "gs-cover");
            cover.src = data.cover;
            cover.alt = "";
            hero.append(cover);
        }
        hero.append(
            box(
                "gs-identity",
                avatar(data.name, data.avatar),
                stack(data.name, "Участники · " + data.members.length + "   /   " + access[data.access])
            )
        );
        if (!data.forwarding) hero.append(hint("Пересылка в другие чаты отключена."));
        if (data.description) hero.append(el("p", "gs-prose", data.description));
        if (data.rules) {
            const rules = el("details");
            rules.append(el("summary", "", "Правила группы"), el("p", "gs-prose", data.rules));
            hero.append(rules);
        }
        body.append(hero);
        const feed = (k) => groupFeed(data.id, k);
        try {
            const [p, pins, polls, topics] = await Promise.all(
                ["pulse", "pins", "polls", "discussed"].map(feed)
            );
            if (!active(v)) return;
            const sum = p.days.reduce((n, d) => n + d.total, 0);
            const peak = Math.max(...p.days.map((d) => d.total), 1);
            const chart = box("gs-chart");
            for (const day of p.days) {
                const dayLabel = new Date(day.day + "T12:00:00Z").toLocaleDateString("ru", {
                    day: "numeric",
                    month: "short",
                    timeZone: "UTC"
                });
                const bar = button("", () => dayPage(day.day, dayLabel));
                bar.title = dayLabel + " · авторов " + day.authors;
                bar.disabled = !day.total;
                const line = el("i");
                line.style.height = 2 + (day.total * 44) / peak + "px";
                bar.append(el("small", "", day.total), line, el("span", "", dayLabel));
                chart.append(bar);
            }
            const word = new Intl.PluralRules("ru").select(sum);
            body.append(
                title(
                    "За 7 дней · " + sum + " " + ({ one: "сообщение", few: "сообщения" }[word] || "сообщений")
                ),
                chart
            );
            for (const [name, items, kind] of [
                ["Закреплено", pins, "pins"],
                ["Опросы", polls, "polls"],
                ["Обсуждают на этой неделе", topics, "discussed"]
            ]) {
                if (!items.length) continue;
                body.append(title(name), ...items.slice(0, 3).map(messageRow));
                if (items.length > 3)
                    body.append(button("Показать все", () => collection(name, kind, "", pulse), "gs-link"));
            }
            if (p.events?.length)
                body.append(
                    title("События"),
                    ...p.events.map((e) =>
                        box("gs-event", el("span", "", events[e.event]), el("small", "", date(e.created)))
                    )
                );
        } catch (e) {
            if (active(v)) notice(groupError(e), true);
        }
    }
    function dayPage(day, name) {
        collection(name + " · UTC", "day", day, pulse);
    }

    function collection(name, kind, query, backTo) {
        page(name, backTo);
        browse(kind, query);
    }
    function journal() {
        collection("Журнал действий", "journal", "");
    }

    const categories = {
        media: "Медиа",
        files: "Файлы",
        links: "Ссылки",
        polls: "Опросы",
        pins: "Закреплённые"
    };
    function library(kind = "media") {
        page("Материалы");
        const line = box("gs-filters");
        for (const [k, name] of Object.entries(categories)) {
            const b = button(name, () => library(k));
            b.setAttribute("aria-pressed", String(kind === k));
            line.append(b);
        }
        const input = field("Поиск по сообщениям и подписям", "", 150);
        input.type = "search";
        const results = box("gs-results");
        let timer;
        input.oninput = () => {
            const v = ++version;
            clearTimeout(timer);
            timer = setTimeout(() => {
                if (active(v)) browse(kind, input.value.trim(), results);
            }, 230);
        };
        body.append(line, input, results);
        browse(kind, "", results);
    }
    function browse(kind, query, target = body) {
        const v = version;
        const list = box(kind === "media" ? "gs-grid" : "gs-stream");
        const more = button("Ещё", fetchPage, "gs-link");
        if (target !== body) target.replaceChildren();
        target.append(list, more);
        let offset = 0;
        async function fetchPage() {
            more.disabled = true;
            more.textContent = "Загрузка…";
            try {
                const rows = await groupFeed(data.id, kind, offset, query);
                if (!active(v)) return;
                more.hidden = rows.length < 31;
                if (!offset && !rows.length)
                    target.append(hint(query ? "Ничего не найдено" : "Здесь пока нет записей."));
                for (const x of rows.slice(0, 30)) {
                    if (kind === "journal") {
                        list.append(
                            box(
                                "gs-event",
                                stack(
                                    events[x.event] || x.event,
                                    [x.author, x.subject, detail(x)].filter(Boolean).join(" · ")
                                ),
                                el("small", "", date(x.created))
                            )
                        );
                    } else if (kind === "media") {
                        const n = messageRow(x);
                        const media = el(x.kind === "photo" ? "img" : "video");
                        media.setAttribute("aria-hidden", "true");
                        if (x.kind === "video") {
                            media.muted = true;
                            media.preload = "metadata";
                        } else media.loading = "lazy";
                        n.prepend(media);
                        list.append(n);
                        signAttachment(x.path)
                            .then((url) => {
                                if (active(v)) media.src = url;
                            })
                            .catch(() => media.remove());
                    } else {
                        const line = box("gs-item", messageRow(x));
                        if (kind === "links")
                            for (const url of x.text.match(/https?:\/\/[^\s<>"']+/gi) || []) {
                                const a = el("a", "gs-link", url);
                                a.href = url;
                                a.rel = "noreferrer noopener";
                                a.target = "_blank";
                                line.append(a);
                            }
                        if (kind === "files")
                            line.append(
                                button(
                                    "Скачать",
                                    () =>
                                        run(async () => {
                                            const a = el("a");
                                            a.href = await signAttachment(x.path, x.filename || true);
                                            if (active(v)) a.click();
                                        }),
                                    "gs-link"
                                )
                            );
                        list.append(line);
                    }
                }
                offset += 30;
            } catch (e) {
                if (active(v)) notice(groupError(e), true);
            } finally {
                more.textContent = "Показать ещё";
                more.disabled = false;
            }
        }
        fetchPage();
    }

    function people() {
        page("Участники · " + data.members.length);
        const query = field("Имя или @юзернейм");
        query.type = "search";
        const list = box("gs-list");
        function filter() {
            const q = query.value.trim().replace(/^@/, "").toLowerCase();
            const members = data.members.filter((m) => (m.name + " " + m.username).toLowerCase().includes(q));
            list.replaceChildren(
                ...members.map((m) => {
                    const name = m.name + (m.id === self.id ? " · вы" : "");
                    const muted = Date.parse(m.until) > Date.now();
                    const item = row(name, "@" + m.username, () => member(m));
                    item.prepend(avatar(m.name, m.avatar));
                    item.lastChild.before(
                        el("small", muted ? "gs-danger" : "", muted ? "Мут" : roles[m.role])
                    );
                    return item;
                })
            );
            if (!members.length) list.append(hint("Никого не нашли."));
        }
        query.oninput = filter;
        body.append(query, list);
        filter();
    }
    function member(m) {
        page("Участник", people);
        const user = m.id;
        body.append(
            box("gs-identity", avatar(m.name, m.avatar), stack(m.name, roles[m.role] + " · @" + m.username))
        );
        if (m.since) body.append(hint("В группе с " + new Date(m.since).toLocaleDateString("ru")));
        body.append(
            row("Открыть профиль", "", () => {
                close();
                openUserProfile(user);
            })
        );
        if (user === self.id || m.role === "owner") return;
        if (can("govern")) {
            const pick = select(
                { admin: roles.admin, moderator: roles.moderator, member: roles.member },
                m.role
            );
            body.append(
                title("Роль"),
                box(
                    "gs-actions",
                    label("Уровень доступа", pick),
                    button("Применить", () => run(save("role", { user, role: pick.value })), "gs-primary")
                )
            );
        }
        if (can("moderate") && Object.keys(roles).indexOf(self.role) < Object.keys(roles).indexOf(m.role)) {
            const muted = Date.parse(m.until) > Date.now();
            const duration = select({ 1: "На час", 24: "На сутки", 168: "На неделю" }, "1");
            body.append(title("Ограничения"));
            if (muted)
                body.append(
                    row("Снять мут", "До " + date(m.until), () => run(save("mute", { user, hours: 0 })))
                );
            else
                body.append(
                    box(
                        "gs-actions",
                        label("Запретить писать", duration),
                        button("Назначить мут", () => run(save("mute", { user, hours: +duration.value })))
                    )
                );
            const denied = new Set(m.deny);
            body.append(hint("Отметьте действия, запрещённые этому участнику независимо от роли."));
            for (const k of ["send", "media", "poll", "pin", "invite"]) {
                const t = toggle(rights[k], denied.has(k));
                t.onchange = (e) => (e.target.checked ? denied.add(k) : denied.delete(k));
                body.append(t);
            }
            body.append(
                button(
                    "Сохранить ограничения",
                    () => run(save("restrict", { user, deny: [...denied] })),
                    "gs-primary"
                )
            );
            for (const [k, text, detail] of [
                ["kick", "Исключить", "Можно будет вернуться по новой ссылке."],
                ["ban", "Заблокировать", "Вход будет закрыт до снятия блокировки."]
            ])
                body.append(
                    row(
                        text,
                        detail,
                        () => confirm(text, m.name + ". " + detail, save(k, { user })),
                        "gs-danger"
                    )
                );
        }
        if (can("govern"))
            body.append(
                row(
                    "Передать владение",
                    m.name,
                    () =>
                        confirm(
                            "Передать владение",
                            "Новым владельцем станет " + m.name + ". Вы станете администратором.",
                            save("transfer", { user })
                        ),
                    "gs-danger"
                )
            );
    }
    function entry() {
        page("Доступ");
        body.append(hint("Приём в группу · " + access[data.access]));
        if (can("invite") && data.access !== "closed") {
            const hours = select({ 1: "1 час", 24: "Сутки", 168: "Неделя" }, "24");
            const uses = select({ 1: "1 вход", 5: "5 входов", 25: "25 входов", 100: "100 входов" }, "1");
            body.append(
                title("Приглашение"),
                box("gs-actions", label("Срок ссылки", hours), label("Лимит", uses)),
                hint(
                    "Заявка расходует одно использование. Скопировать ссылку можно только сразу после создания."
                ),
                button(
                    "Создать ссылку",
                    () =>
                        run(async () => {
                            const v = version;
                            const { token } = await action("ticket", {
                                hours: +hours.value,
                                uses: +uses.value
                            });
                            if (!active(v)) return;
                            page("Ссылка готова", () => load("entry"));
                            const link = field(
                                "Приглашение",
                                location.origin + location.pathname + "#join=" + token,
                                500
                            );
                            link.readOnly = true;
                            link.onclick = () => link.select();
                            body.append(
                                hint("Отправляйте ссылку только тем, кого хотите пригласить."),
                                link,
                                button(
                                    "Скопировать",
                                    async () => {
                                        try {
                                            await navigator.clipboard.writeText(link.value);
                                            notice("Ссылка скопирована");
                                        } catch {
                                            link.select();
                                            notice("Скопируйте выделенную ссылку вручную.");
                                        }
                                    },
                                    "gs-primary"
                                )
                            );
                        }),
                    "gs-primary"
                )
            );
            if (data.tickets?.length) body.append(title("Действующие ссылки"));
            for (const t of data.tickets || [])
                body.append(
                    row("До " + date(t.expires), "Осталось · " + t.left + "   /   Отозвать", () =>
                        confirm(
                            "Отозвать ссылку",
                            "Вход по этой ссылке станет недоступен.",
                            save("revoke", { id: t.id })
                        )
                    )
                );
        }
        if (can("review")) {
            body.append(title("Заявки · " + (data.requests?.length || 0)));
            if (!data.requests?.length) body.append(hint("Новых заявок нет."));
            for (const m of data.requests || []) {
                const line = box(
                    "gs-actions",
                    stack(m.name || m.username, "@" + m.username + " · " + date(m.sent)),
                    button("Отклонить", () => run(save("reject", { user: m.id })), "gs-danger")
                );
                if (data.access !== "closed")
                    line.append(button("Принять", () => run(save("approve", { user: m.id })), "gs-primary"));
                body.append(line);
            }
        }
        if (can("moderate")) {
            body.append(title("Заблокированы · " + (data.bans?.length || 0)));
            for (const m of data.bans || [])
                body.append(
                    row(m.name || m.username, "@" + m.username + " · Снять блокировку", () =>
                        confirm(
                            "Разблокировать",
                            m.name + " сможет снова вступить по приглашению.",
                            save("unban", { user: m.id })
                        )
                    )
                );
        }
    }

    function settings() {
        page("Настройки");
        const pick = select(
            { all: "Все сообщения", mentions: "Только @упоминания", silent: "Без уведомлений" },
            Date.parse(chat.quietUntil)>Date.now()?"silent":self.alerts
        );
        pick.onchange = () => run(async()=>{
            if(pick.value!=="silent" && Date.parse(chat.quietUntil)>Date.now()){
                await inboxAction(chat,"quiet",0);
                chat.quietUntil=null;
            }
            await save("notify",{alerts:pick.value})();
            document.dispatchEvent(new Event("upwave:alerts"));
        });
        body.append(
            label("Уведомления группы", pick),
            hint("Для других открытых чатов. Счётчик непрочитанных сохраняется.")
        );
        if (Date.parse(self.until) > Date.now())
            body.append(hint("Вы не можете писать до " + date(self.until)));
        if (self.deny?.length)
            body.append(hint("Ограничено · " + self.deny.map((k) => rights[k]).join(", ")));
        if (can("edit"))
            body.append(row("Оформление и правила", "Название, изображения, описание и цвет", edit));
        if (can("govern"))
            body.append(
                row("Приватность и роли", "Порядок вступления и права участников", permissions),
                hint("Для передачи владения выберите участника в списке.")
            );
        const owner = can("govern");
        const text = owner ? "Удалить группу" : "Выйти из группы";
        const detail = owner
            ? "Переписка будет удалена для всех участников. Это действие необратимо."
            : "Для повторного входа потребуется приглашение.";
        body.append(
            row(
                text,
                detail,
                () =>
                    confirm(
                        text,
                        detail,
                        async () => {
                            const v = version,
                                id = chat.id;
                            await action(owner ? "delete" : "leave", owner ? { confirm: data.name } : {});
                            if (active(v)) {
                                close();
                                api.remove(id);
                            }
                        },
                        owner ? data.name : null
                    ),
                "gs-danger"
            )
        );
    }
    function permissions() {
        page("Приватность и роли", settings);
        const pick = select(access, data.access);
        const forwarding = toggle("Разрешить пересылку в другие чаты", data.forwarding);
        body.append(
            label("Вступление", pick),
            hint("В закрытой группе все ссылки отзываются. Историю видят только участники, включая новых."),
            forwarding
        );
        const matrix = structuredClone(data.matrix);
        for (const role of ["admin", "moderator", "member"]) {
            const details = el("details");
            details.append(el("summary", "", roles[role]));
            for (const [k, name] of Object.entries(rights)) {
                if (role === "member" && ["review", "moderate", "log", "edit"].includes(k)) continue;
                const t = toggle(name, matrix[role].includes(k));
                t.onchange = (e) =>
                    (matrix[role] = e.target.checked
                        ? [...matrix[role], k]
                        : matrix[role].filter((x) => x !== k));
                details.append(t);
            }
            body.append(details);
        }
        body.append(
            hint(
                "Модерация действует только на младшие роли. Запрет сообщений также отключает реакции, голосование, вложения и закрепление."
            ),
            button(
                "Сохранить",
                () =>
                    run(
                        save("access", {
                            access: pick.value,
                            rights: matrix,
                            forwarding: forwarding.lastChild.checked
                        })
                    ),
                "gs-primary"
            )
        );
    }
    function edit() {
        const v = page("Оформление", settings);
        const name = field("Название", data.name),
            description = field("О группе", data.description, 700),
            rules = field("Правила", data.rules, 3000);
        const preview = box("gs-art"),
            files = {};
        preview.dataset.tone = data.accent;
        body.append(preview);
        for (const key of ["cover", "avatar"]) {
            const cover = key === "cover";
            const area = box("gs-" + key + "-edit");
            const picker = el("input");
            picker.type = "file";
            picker.hidden = true;
            picker.accept = "image/jpeg,image/png,image/webp";
            const reset = button(
                "Убрать",
                () => {
                    files[key] = null;
                    showImage(null);
                },
                "gs-link"
            );
            function showImage(src) {
                area.replaceChildren();
                if (src) {
                    const img = el("img");
                    img.alt = "";
                    img.src = src;
                    area.append(img);
                } else area.append(icon("camera"));
                reset.hidden = !src;
            }
            showImage(data[key]);
            picker.onchange = () =>
                run(async () => {
                    const file = picker.files[0];
                    picker.value = "";
                    if (!file) return;
                    const encoded = await groupImage(file, cover);
                    if (active(v)) {
                        files[key] = encoded;
                        showImage(encoded);
                    }
                });
            preview.append(area);
            body.append(
                box(
                    "gs-actions",
                    button(cover ? "Изменить обложку" : "Изменить аватар", () => picker.click()),
                    reset,
                    picker
                )
            );
        }
        const accent = select(colors, data.accent);
        accent.onchange = () => (preview.dataset.tone = accent.value);
        body.append(
            label("Цвет группы", accent),
            label("Название", name),
            label("Описание", description),
            label("Правила", rules),
            button(
                "Сохранить",
                () =>
                    run(
                        save(
                            "edit",
                            {
                                name: name.value.trim(),
                                description: description.value.trim(),
                                rules: rules.value.trim(),
                                accent: accent.value,
                                ...files
                            },
                            "pulse"
                        )
                    ),
                "gs-primary"
            )
        );
    }

    byId("gsClose").append(icon("close"));
    byId("gsClose").onclick = () => {
        if (!busy) close();
    };
    back.append(icon("back"));
    back.onclick = () => previous?.();
    byId("gsRefresh").append(icon("refresh"));
    byId("gsRefresh").onclick = () => {
        if (!busy) load();
    };
    dialog.addEventListener("cancel", (e) => {
        e.preventDefault();
        if (!busy) previous ? previous() : close();
    });
    dialog.addEventListener("click", (e) => {
        if (
            e.target === dialog &&
            !busy &&
            (e.clientX < dialog.getBoundingClientRect().left ||
                e.clientX > dialog.getBoundingClientRect().right ||
                e.clientY < dialog.getBoundingClientRect().top ||
                e.clientY > dialog.getBoundingClientRect().bottom)
        )
            close();
    });
    for (const id of ["createGroup", "joinGroup"])
        byId(id).onclick = () => {
            byId("closeNewChatButton").click();
            launch(id === "joinGroup");
        };
    window.addEventListener("hashchange", fromLink);
    return { show, close, fromLink, opened: () => dialog.open, group: () => chat };
}
