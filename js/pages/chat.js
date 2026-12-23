
import { openUserProfile, prepareProfile } from "./profile.js";
import { chatSubtitle, chatTone } from "../components/chatIdentity.js";
import { watchActivity } from "../services/activity.js";
import { supabase } from "../services/supabase.js";

let stopHeaderActivity;
let stopTyping;
const typingTab = crypto.randomUUID?.() || Math.random().toString(36).slice(2);

/* ==============================
   ПРОВЕРКА ПОЛОЖЕНИЯ ПРОКРУТКИ
============================== */

const BOTTOM_THRESHOLD = 100;

export function isMessagesAtBottom() {
    const messagesArea = document.getElementById("messagesArea");

    if (!messagesArea) return true;

    const distanceFromBottom =
        messagesArea.scrollHeight
        - messagesArea.clientHeight
        - messagesArea.scrollTop;

    return distanceFromBottom <= BOTTOM_THRESHOLD;
}

/* ==============================
   ПРОКРУТКА ВНИЗ
============================== */

export function scrollMessagesToBottom() {
    const messagesArea = document.getElementById("messagesArea");

    if (!messagesArea) return;

    messagesArea.scrollTop = messagesArea.scrollHeight;

    requestAnimationFrame(() => {
        messagesArea.scrollTop = messagesArea.scrollHeight;
    });
}

/* ==============================
   ОТКРЫТИЕ ЧАТА
============================== */

export function openChat(chat, showGroup) {
    const welcome = document.getElementById("welcomeScreen");
    const messagesList = document.getElementById("messagesList");
    const messageFooter = document.getElementById("messageFooter");
    const chatHeader = document.getElementById("chatHeader");

    const headerName = document.getElementById("headerName");
    const headerAvatar = document.getElementById("headerAvatar");
    const headerStatus = document.getElementById("headerStatus");

    welcome.hidden = true;
    chatHeader.closest(".main-content").dataset.tone = chat.accent || chatTone(chat.id);

    chatHeader.hidden = false;
    messagesList.hidden = false;
    messageFooter.hidden = false;

    headerName.textContent = chat.name || "Пользователь";

    headerAvatar.replaceChildren();

    if (chat.avatarUrl) {
        const image = document.createElement("img");

        image.src = chat.avatarUrl;
        image.alt = "";
        image.className = "avatar-image";

        headerAvatar.append(image);
    } else {
        headerAvatar.textContent = chat.type === "group"
            ? (Array.from(chat.name || "Г")[0].toLocaleUpperCase("ru-RU"))
            : (chat.avatar || "?");
    }

    stopHeaderActivity?.();
    stopHeaderActivity = null;
    stopTyping?.();
    stopTyping = null;
    headerStatus.textContent = chatSubtitle(chat);
    if (chat.type !== "group" && chat.userId && !chat.saved) {
        stopHeaderActivity = watchActivity(chat.userId, headerStatus);
        const input = document.getElementById("messageInput");
        const channel = supabase.channel("upwave-typing-" + chat.id);
        let timer;
        const send = typing => channel.send({
            type: "broadcast",
            event: "typing",
            payload: { tab: typingTab, typing }
        }).catch(() => {});
        channel.on("broadcast", { event: "typing" }, ({ payload }) => {
            if (payload?.tab === typingTab) return;
            clearTimeout(timer);
            if (payload?.typing) {
                headerStatus.textContent = "печатает";
                timer = setTimeout(() => {
                    stopHeaderActivity?.();
                    stopHeaderActivity = watchActivity(chat.userId, headerStatus);
                }, 2500);
            }
        }).subscribe();
        const onInput = () => send(Boolean(input.value.trim()));
        input?.addEventListener("input", onInput);
        stopTyping = () => {
            clearTimeout(timer);
            input?.removeEventListener("input", onInput);
            supabase.removeChannel(channel);
        };
    }

    const canOpenProfile =
        chat.type !== "group" && Boolean(chat.userId);

    const info = chatHeader.querySelector(".chat-header-info");
    const group = (chat.saved || chat.type === "group") && Boolean(showGroup);
    info.tabIndex = group || canOpenProfile ? 0 : -1;
    info.setAttribute("role",group || canOpenProfile ? "button" : "group");
    info.title = chat.saved ? "Мои материалы" : group ? "Открыть группу" : "Профиль";
    info.onkeydown = event => {
        if (event.key === "Enter" || event.key === " ") { event.preventDefault(); info.click(); }
    };
    chatHeader.classList.toggle("group-header",group);
    chatHeader.classList.toggle(
        "profile-clickable",
        canOpenProfile
    );

    chatHeader.onpointerenter = canOpenProfile ? () => prepareProfile(chat.userId) : null;
    chatHeader.onclick = group ? event => { if (!event.target.closest("button")) showGroup(); } : canOpenProfile
        ? (event) => {
            if (event.target.closest("button")) return;

            openUserProfile(chat.userId);
        }
        : null;
}

/* ==============================
   ПОЛУЧЕНИЕ ДАТЫ СООБЩЕНИЯ
============================== */

function getMessageDate(message) {
    if (!message.createdAt) return null;

    const date = new Date(message.createdAt);

    if (Number.isNaN(date.getTime())) {
        return null;
    }

    return date;
}

/* ==============================
   ФОРМАТИРОВАНИЕ ДАТЫ
============================== */

function getDateLabel(date) {
    const now = new Date();

    const today = new Date(
        now.getFullYear(),
        now.getMonth(),
        now.getDate()
    );

    const messageDay = new Date(
        date.getFullYear(),
        date.getMonth(),
        date.getDate()
    );

    const difference = Math.round(
        (today.getTime() - messageDay.getTime())
        / 86400000
    );

    if (difference === 0) return "Сегодня";
    if (difference === 1) return "Вчера";

    const options = {
        day: "numeric",
        month: "long"
    };

    if (date.getFullYear() !== now.getFullYear()) {
        options.year = "numeric";
    }

    return new Intl.DateTimeFormat("ru-RU", options)
        .format(date);
}

/* ==============================
   ПЛАВАЮЩАЯ ДАТА
============================== */

function updateFloatingDate(messagesArea, messagesList) {
    const floatingDate = messagesArea.querySelector(
        ".floating-message-date"
    );

    if (!floatingDate) return;

    const label = floatingDate.querySelector(
        ".floating-message-date-label"
    );

    if (!label) return;

    const areaRect = messagesArea.getBoundingClientRect();

    const messages = messagesList.querySelectorAll(".message");

    let visibleMessage = null;

    for (const message of messages) {
        const rect = message.getBoundingClientRect();

        if (
            rect.bottom > areaRect.top + 12
            && rect.top < areaRect.bottom
        ) {
            visibleMessage = message;
            break;
        }
    }

    const dateLabel = visibleMessage?.dataset.dateLabel;

    if (!dateLabel) {
        floatingDate.hidden = true;
        return;
    }

    label.textContent = dateLabel;
    floatingDate.hidden = false;
}

/* ==============================
   ИНИЦИАЛИЗАЦИЯ ПЛАВАЮЩЕЙ ДАТЫ
============================== */

function initFloatingDate(messagesArea, messagesList) {
    let floatingDate = messagesArea.querySelector(
        ".floating-message-date"
    );

    if (!floatingDate) {
        floatingDate = document.createElement("div");

        floatingDate.className = "floating-message-date";
        floatingDate.hidden = true;

        const label = document.createElement("span");

        label.className = "floating-message-date-label";

        floatingDate.append(label);

        messagesArea.prepend(floatingDate);
    }

    if (messagesArea.dataset.dateListenerInitialized !== "true") {
        let updateScheduled = false;

        messagesArea.addEventListener("scroll", () => {
            if (updateScheduled) return;

            updateScheduled = true;

            requestAnimationFrame(() => {
                updateFloatingDate(messagesArea, messagesList);
                updateScheduled = false;
            });
        }, { passive: true });

        messagesArea.dataset.dateListenerInitialized = "true";
    }

    updateFloatingDate(messagesArea, messagesList);
}

/* ==============================
   СОЗДАНИЕ СООБЩЕНИЯ
============================== */

const renderedMessages = new WeakMap();

function createMessageElement(message, chat) {
    const messageElement = document.createElement("div");

    messageElement.className = message.own
        ? "message own"
        : "message";

    messageElement.dataset.messageId = String(message.id);

    const date = getMessageDate(message);

    if (date) {
        messageElement.dataset.dateLabel = getDateLabel(date);
    }

    if (message.author && !message.own) {
        const author = document.createElement("div");

        author.className = "message-author";
        author.textContent = message.author;

        const authorId = chat.type === "group"
            ? message.senderId
            : chat.userId;

        if (authorId) {
            author.classList.add("profile-clickable");
            author.onpointerenter = () => prepareProfile(authorId);

            author.addEventListener("click", () => {
                openUserProfile(authorId);
            });
        }

        messageElement.append(author);
    }

    const bubble = document.createElement("div");

    bubble.className = "message-bubble";
    bubble.textContent = message.text || "";

    const time = document.createElement("div");

    time.className = "message-time";
    time.textContent = message.time || "";

    if (!message.pending && !message.failed) {
        const more = document.createElement("button");
        more.type = "button";
        more.className = "message-more";
        more.setAttribute("aria-label", "Действия с сообщением");
        more.setAttribute("aria-haspopup", "dialog");
        more.textContent = "•••";
        time.append(more);
    }
    messageElement.append(bubble, time);
    renderedMessages.set(messageElement, message);

    if (message.pending) {
        const status = document.createElement("div");

        status.className = "message-status";
        status.textContent = "Отправляется...";

        messageElement.append(status);
    }

    if (message.failed) {
        const status = document.createElement("div");

        status.className = "message-status message-failed";
        status.textContent = "Не отправлено";

        messageElement.append(status);
    }

    return messageElement;
}

/* ==============================
   ОТОБРАЖЕНИЕ СООБЩЕНИЙ
============================== */

export function prependMessages(chat, older) {
    const list = document.getElementById("messagesList");
    const area = document.getElementById("messagesArea");
    const anchor = list.querySelector(".message");
    if (!anchor) return renderMessages(chat, { forceBottom: false });
    const top = anchor.getBoundingClientRect().top;
    const fragment = document.createDocumentFragment();
    for (const message of older) {
        fragment.append(createMessageElement(message, chat));
    }
    const button = list.querySelector(".history-button");
    if (chat.hasOlder) {
        button.disabled = false;
        button.textContent = "Показать предыдущие";
    } else {
        button.remove();
    }
    anchor.before(fragment);
    area.scrollTop += anchor.getBoundingClientRect().top - top;
    updateFloatingDate(area, list);
}

export function renderMessages(chat, options = {}) {
    const messagesList = document.getElementById("messagesList");
    const messagesArea = document.getElementById("messagesArea");

    if (!messagesList || !messagesArea) return;

    const previousScrollTop = messagesArea.scrollTop;
    const wasAtBottom = isMessagesAtBottom();

    const rows = [];

    if (chat.hasOlder) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "history-button";
        button.disabled = Boolean(chat.loadingOlder);
        button.textContent = chat.loadingOlder ? "Загрузка…" : "Показать предыдущие";
        rows.push(button);
    }

    // Сохраняем узлы неизменённых сообщений, включая воспроизводимое видео.
    const existing = new Map(Array.from(messagesList.children, row => [renderedMessages.get(row), row]));
    for (const message of chat.messages || []) {
        rows.push(existing.get(message) || createMessageElement(message, chat));
    }
    const keep = new Set(rows);
    for (const node of [...messagesList.childNodes]) {
        if (!keep.has(node)) node.remove();
    }
    rows.forEach((row, index) => {
        const next = messagesList.children[index];
        if (row !== next) messagesList.insertBefore(row, next || null);
    });
    const first = messagesList.firstChild;

    initFloatingDate(messagesArea, messagesList);

    const shouldScrollToBottom =
        options.forceBottom === true
        || (
            options.forceBottom !== false
            && wasAtBottom
        );

    requestAnimationFrame(() => {
        if (first !== messagesList.firstChild) return;
        if (shouldScrollToBottom) {
            messagesArea.scrollTop = messagesArea.scrollHeight;
        } else {
            messagesArea.scrollTop = previousScrollTop;
        }

        updateFloatingDate(messagesArea, messagesList);
    });
}
