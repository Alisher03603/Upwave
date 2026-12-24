import { groupAction } from "../services/groups.js";
import { chatAction, chatSnapshot, sendFile } from "../services/chatActions.js";
import { initChatSearch, button, byId, el, forgetMedia, renderDetails } from "./chatDetails.js";
import { initChatMenus } from "./chatMenus.js";

function explain(error) {
    if (error.code === "PGRST202") return "Новые функции чата ещё не подключены на сервере.";
    return ({
        access_denied: "Недостаточно прав.",
        message_unavailable: "Сообщение уже недоступно.",
        invalid_poll: "Проверьте вопрос и варианты ответа.",
        invalid_media: "Не удалось прикрепить файл.",
        chat_blocked: "В этом чате нельзя отправлять сообщения.",
        forward_disabled: "В этой группе отключена пересылка.",
        target_unavailable: "В выбранный чат нельзя переслать сообщение."
    })[error.message] || "Не удалось выполнить действие. Проверьте подключение и попробуйте ещё раз.";
}

export function initChatTools(api) {
    const { current, user, chats, jump, scheduleReadCheck } = api;
    const list = byId("messagesList");
    const area = byId("messagesArea");
    const pins = byId("chatPins");
    const blocked = byId("chatBlocked");
    const dialog = byId("chatDialog");
    const notice = byId("chatNotice");
    const search = initChatSearch(api);
    const menus = initChatMenus({ ...api, run, notify });
    let timer, noticeTimer, version = 0, acting = false;
    let items = {};
    let lastHeader = "";

    function notify(text) {
        clearTimeout(noticeTimer);
        notice.textContent = text;
        notice.hidden = false;
        noticeTimer = setTimeout(() => { notice.hidden = true; }, 2900);
    }

    function header(chat) {
        const key = JSON.stringify([chat.pins, chat.blocked, chat.canSend,chat.mutedUntil,chat.rights]);
        if (key === lastHeader) return;
        lastHeader = key;
        const pin = chat.pins?.[0];
        pins.hidden = !pin;
        pins.replaceChildren();
        if (pin) {
            const first = button("", () => jump(chat, pin.id), "chat-pin");
            first.append(el("b", "", "Закреплено"), el("span", "", pin.text));
            pins.append(first);
            if (chat.pins.length > 1) pins.append(button("Все · " + chat.pins.length, menus.pins));
        }
        const locked = chat.canSend === false;
        byId("chatAttach").hidden = !!chat.rights && !chat.rights.some(r=>r==="media"||r==="poll");
        byId("messageFooter").hidden = locked;
        blocked.hidden = !locked;
        blocked.replaceChildren();
        if (locked) {
            blocked.append(el("span", "", chat.blocked ? "Вы заблокировали пользователя" : Date.parse(chat.mutedUntil)>Date.now() ? "Мут до "+new Date(chat.mutedUntil).toLocaleString("ru") : "Отправка сообщений недоступна"));
            if (chat.blocked) blocked.append(button("Разблокировать", menus.block));
        }
    }

    function schedule() {
        clearTimeout(timer);
        if (current() && !document.hidden) timer = setTimeout(sync, 65);
    }

    async function sync() {
        const chat = current();
        if (!chat || document.hidden || byId("messageInput").disabled) return;
        const request = ++version;
        const ids = chat.messages.filter(m => !m.pending && !m.failed).map(m => String(m.id));
        try {
            const data = await chatSnapshot(chat.id, ids);
            if (request !== version || current() !== chat) return;
            const atEnd = area.scrollHeight - area.scrollTop - area.clientHeight < 5;
            chat.serverWarning = false;
            items = data.items;
            chat.pins = data.pins;
            chat.canSend = data.canSend;
            chat.blocked = data.blocked;
            header(chat);
            const missing = new Set(ids.filter(id => !items[id]));
            if (missing.size) {
                api.removeMissing(chat, missing);
                search.refresh();
            }
            for (const row of list.querySelectorAll(".message")) {
                const id = row.dataset.messageId;
                if (items[id]) renderDetails(row, items[id], chat,
                    (action, args) => run(action, { id, ...args }), menus.view);
            }
            if (atEnd) area.scrollTo({ top: area.scrollHeight, behavior: "instant" });
            scheduleReadCheck();
        } catch (error) {
            if (request !== version || current() !== chat) return;
            if (!chat.serverWarning) {
                chat.serverWarning = true;
                notify(error.code === "PGRST202" ? explain(error) : "Не удалось обновить чат. Повторим автоматически.");
                console.warn("Ошибка обновления чата", error.code || error.message);
            }
        }
    }

    function changed(event) {
        const chat = chats().find(c => String(c.id) === String(event?.chat_id));
        if (!chat) return;
        if (event.kind === "history") {
            api.invalidate(chat);
            if (chat === current()) search.refresh();
        }
        if (chat === current()) schedule();
    }

    async function run(action, args = {}, success = "") {
        const chat = current();
        const owner = user();
        if (!chat || !owner || acting) return;
        const removed = action === "clear"
            ? new Set(chat.messages.filter(item => !item.pending).map(item => String(item.id)))
            : new Set([args.id]);
        acting = true;
        if (dialog.open) menus.busy(true);
        try {
            const result = action === "remove_message" ? await groupAction(chat.id,action,args)
                : action === "media"
                ? await sendFile(chat.id, owner.id, args.file, args.text)
                : await chatAction(chat.id, action, args);
            if (user() !== owner) return;
            if (result.message) api.receive(result.message);
            if (["clear", "delete", "hide", "remove_message"].includes(action)) {
                if (chat === current()) {
                    version++;
                    if (action === "clear") chat.hasOlder = false;
                    chat.pins = (chat.pins || []).filter(pin => !removed.has(String(pin.id)));
                    header(chat);
                    api.removeMissing(chat, removed);
                    search.refresh();
                }
                api.invalidate(chat);
            }
            if (current() !== chat) return;
            if (dialog.open) menus.close();
            if (success) notify(success);
            if (result.message && action !== "forward") area.scrollTop = area.scrollHeight;
            schedule();
            return true;
        } catch (error) {
            if (current() !== chat) return;
            if (dialog.open) {
                menus.busy(false);
                byId("chatActionError").textContent = explain(error);
            } else notify(explain(error));
            schedule();
        } finally {
            acting = false;
        }
    }

    function showMessage(row) {
        if (!row?.isConnected || dialog.open) return;
        const id = row.dataset.messageId;
        const message = current()?.messages.find(item => String(item.id) === id);
        if (!message || message.pending || message.failed || acting) return;
        menus.message(message, items[id]);
    }
    let hold, suppressed;
    function cancelHold() {
        clearTimeout(hold?.timer);
        hold = null;
    }
    list.addEventListener("pointerdown", event => {
        cancelHold();
        suppressed = null;
        const row = event.target.closest(".message");
        if (!row || event.pointerType !== "touch" || !event.isPrimary ||
            event.target.closest(".message-author, a, button:not(.chat-photo)")) return;
        hold = { x:event.clientX, y:event.clientY, timer:setTimeout(()=>{
            cancelHold();
            suppressed = row;
            if (!matchMedia("(prefers-reduced-motion: reduce)").matches)
                row.animate([{transform:"scale(1)"},{transform:"scale(.98)"},{transform:"scale(1)"}],160);
            showMessage(row);
        },460) };
    });
    list.addEventListener("pointermove", e=>{
        if (hold && Math.hypot(e.clientX-hold.x,e.clientY-hold.y)>10) cancelHold();
    });
    for(const type of ["pointerup","pointercancel"]) window.addEventListener(type,cancelHold);
    area.addEventListener("scroll",cancelHold,{passive:true});
    list.addEventListener("click", e=>{
        if(suppressed?.contains(e.target)){
            e.preventDefault();
            e.stopImmediatePropagation();
            suppressed=null;
        }
    },true);
    list.addEventListener("contextmenu", e=>{
        const row=e.target.closest(".message");
        if(!row || e.target.closest(".message-author")) return;
        e.preventDefault();
        if(!hold && e.pointerType!=="touch") showMessage(row);
    });
    list.addEventListener("keydown", e=>{
        if(e.key==="ContextMenu" || (e.shiftKey && e.key==="F10")){
            e.preventDefault();
            showMessage(e.target.closest(".message"));
        }
    });

    function close() {
        cancelHold();
        version++;
        clearTimeout(timer);
        menus.close();
        search.close();
        list.querySelectorAll("video").forEach(video => video.pause());
        blocked.hidden = pins.hidden = notice.hidden = true;
        pins.replaceChildren();
        blocked.replaceChildren();
        lastHeader = "";
        items = {};
    }

    function open(chat) {
        close();
        header(chat);
        schedule();
    }

    // Отмечаем только полученное сообщение, когда открытый чат действительно долистали до конца.
    async function read(chat) {
        const latest = chat.messages.findLast(item => !item.own && !item.pending);
        if (!latest || !items[latest.id] || chat.receiptId === latest.id) return;
        chat.receiptId = latest.id;
        try {
            await chatAction(chat.id, "read", { id: String(latest.id) });
        } catch {
            if (chat.receiptId === latest.id) chat.receiptId = null;
        }
    }

    new MutationObserver(records => {
        for (const record of records) {
            for (const node of record.removedNodes) {
                if (!node.isConnected) forgetMedia(node);
            }
        }
        schedule();
    }).observe(list, { childList: true });
    document.addEventListener("visibilitychange", schedule);
    window.addEventListener("online", schedule);
    // Подстраховка на случай пропуска события Realtime.
    setInterval(schedule, 30000);
    return { open, close, changed, read, refresh:schedule };
}
