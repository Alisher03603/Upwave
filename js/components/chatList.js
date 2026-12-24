
import {symbol,quiet} from "./inboxMenu.js";
import { isTyping } from "../services/typing.js";
import { chatTone } from "./chatIdentity.js";
import { observeInbox } from "./inboxActivity.js";

const clock = new Intl.DateTimeFormat("ru-RU", { hour: "2-digit", minute: "2-digit" });
const weekday = new Intl.DateTimeFormat("ru-RU", { weekday: "short" });
const compactDate = new Intl.DateTimeFormat("ru-RU", { day: "2-digit", month: "2-digit" });
const fullDate = new Intl.DateTimeFormat("ru-RU", { day: "2-digit", month: "2-digit", year: "2-digit" });
const calendarDay = date => Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());

export function inboxTime(date, now = new Date()) {
    const days = (calendarDay(now) - calendarDay(date)) / 86400000;
    if (days <= 0) return clock.format(date);
    if (days === 1) return "Вчера";
    if (days < 7) return weekday.format(date);
    return (now.getFullYear() === date.getFullYear() ? compactDate : fullDate).format(date);
}

function timeLabel(className, timestamp, fallback) {
    const time = document.createElement("time");
    time.className = className;
    const sent = new Date(timestamp);
    if (timestamp && Number.isFinite(sent.getTime())) {
        time.dateTime = sent.toISOString();
        time.textContent = inboxTime(sent);
        time.title = sent.toLocaleString("ru-RU");
    } else time.textContent = fallback || "";
    return time;
}

function updateDates() {
    const now = new Date();
    for (const time of document.querySelectorAll("#chatList time[datetime]")) {
        time.textContent = inboxTime(new Date(time.dateTime), now);
    }
    const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    setTimeout(updateDates, midnight - now + 100);
}
updateDates();

/* ==============================
   ПЕРВАЯ БУКВА НИКНЕЙМА
============================== */

function getNicknameInitial(nickname) {
    const value = String(nickname || "").trim();

    if (!value) return "?";

    if (typeof Intl.Segmenter === "function") {
        const segmenter = new Intl.Segmenter("ru", {
            granularity: "grapheme"
        });

        const firstCharacter = segmenter
            .segment(value)
            [Symbol.iterator]()
            .next().value?.segment;

        return firstCharacter?.toLocaleUpperCase("ru-RU") || "?";
    }

    return Array.from(value)[0].toLocaleUpperCase("ru-RU");
}

/* ==============================
   ОТОБРАЖЕНИЕ АВАТАРКИ
============================== */

function renderAvatar(avatar, chat) {
    avatar.replaceChildren();

    if (chat?.type === "group" && !chat.avatarUrl) {
        avatar.textContent = getNicknameInitial(chat.name);
        return;
    }

    if (chat?.avatarUrl) {
        const image = document.createElement("img");

        image.src = chat.avatarUrl;
        image.alt = "";
        image.className = "avatar-image";
        image.onerror = () => { avatar.textContent = getNicknameInitial(chat.nickname || chat.name); };

        avatar.append(image);
        return;
    }

    avatar.textContent = getNicknameInitial(chat?.nickname || chat?.name);
}

/* ==============================
   ПОЛУЧЕНИЕ СЛОВ ДЛЯ ВЫДЕЛЕНИЯ
============================== */

function getSearchWords(query) {
    return [
        ...new Set(
            String(query || "")
                .trim()
                .split(/\s+/)
                .filter(Boolean)
        )
    ].sort((a, b) => b.length - a.length);
}

/* ==============================
   ВЫДЕЛЕНИЕ СОВПАДЕНИЙ В ТЕКСТЕ
============================== */

function highlightSearchText(text, query) {
    const value = String(text || "");
    const words = getSearchWords(query);

    const fragment = document.createDocumentFragment();

    if (!words.length || !value) {
        fragment.append(document.createTextNode(value));
        return fragment;
    }

    const escapedWords = words.map(word =>
        word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
    );

    const expression = new RegExp(
        `(${escapedWords.join("|")})`,
        "giu"
    );

    let lastIndex = 0;
    let match;

    while ((match = expression.exec(value)) !== null) {
        // Обычный текст перед совпадением.
        if (match.index > lastIndex) {
            fragment.append(
                document.createTextNode(
                    value.slice(lastIndex, match.index)
                )
            );
        }

        // Выделенное совпадение.
        const highlight = document.createElement("mark");

        highlight.className = "search-text-highlight";
        highlight.textContent = match[0];

        fragment.append(highlight);

        lastIndex = expression.lastIndex;

        // Защита от бесконечного цикла.
        if (match[0].length === 0) {
            expression.lastIndex++;
        }
    }

    // Оставшаяся часть текста.
    if (lastIndex < value.length) {
        fragment.append(
            document.createTextNode(value.slice(lastIndex))
        );
    }

    return fragment;
}

/* ==============================
   ОТОБРАЖЕНИЕ СПИСКА ЧАТОВ
============================== */

export function renderChatList(
    chats,
    onSelect,
    messages = [],
    onMessageSelect = () => {},
    allChats = chats,
    drafts = new Map(),
    viewerId
) {
    const chatList = document.getElementById("chatList");

    if (!chatList) return;

    const focusedId = chatList.contains(document.activeElement)
        ? document.activeElement.dataset.id : null;
    chatList.replaceChildren();

    const searchInput = document.getElementById("searchInput");
    const searchQuery = searchInput?.value || "";

    // Обычные чаты.
    chats.forEach(chat => {
        const item = document.createElement("button");
        item.type = "button";
        item.dataset.tone = chat.accent || chatTone(chat.id);

        item.className = "chat-item";
        item.classList.toggle("pinned", Boolean(chat.slot));
        const silent=quiet(chat)||chat.alerts==="silent";
        item.classList.toggle("quiet",silent);
        item.setAttribute("aria-haspopup","dialog");
        item.dataset.id = chat.id;

        const avatar = document.createElement("span");
        avatar.setAttribute("aria-hidden", "true");
        avatar.className = "avatar avatar-cyan";

        renderAvatar(avatar, chat);
        const portrait = document.createElement("span");
        portrait.className = "chat-portrait";
        portrait.append(avatar);
        if (chat.saved) {
            portrait.append(symbol("saved", "Личный чат"));
        } else if (chat.type === "direct" && chat.userId && !chat.blocked && chat.canSend !== false) {
            portrait.dataset.peer = chat.userId;
        }

        const content = document.createElement("span");
        content.className = "chat-item-content";

        const top = document.createElement("span");
        top.className = "chat-item-top";

        const name = document.createElement("strong");
        name.className = "chat-item-name";
        name.textContent = chat.name || "Пользователь";

        const time = timeLabel("chat-item-time", chat.lastMessageAt, chat.time);

        const bottom = document.createElement("span");
        bottom.className = "chat-item-bottom";

        const message = document.createElement("span");
        message.className = "chat-item-message";
        message.classList.toggle("typing",isTyping(chat.id));
        message.textContent = isTyping(chat.id) ? "печатает…" : chat.lastMessage || "";
        if (chat.lastMessage) {
            message.title = chat.lastMessage;
        }

        if(chat.channel)top.append(symbol("channel","Канал"));
        top.append(name);
        if(chat.slot)top.append(symbol("pin","Закреплено"));
        if(silent)top.append(symbol("quiet","Без уведомлений"));
        if (drafts.has(chat.id)) {
            const label = document.createElement("span");
            label.className = "chat-draft";
            label.textContent = "Черновик";
            top.append(label);
        }
        if (chat.requests) {
            const badge = document.createElement("span");
            badge.className = "chat-draft";
            badge.textContent = "Заявки · " + chat.requests;
            top.append(badge);
        }
        top.append(time);
        bottom.append(message);
        if(chat.marked&&!chat.unread)bottom.append(symbol("unread","Отмечено непрочитанным"));
        if (chat.unread > 0) {
            const badge = document.createElement("span");
            badge.className = "chat-unread";
            badge.textContent = chat.unread > 99 ? "99+" : String(chat.unread);
            badge.title = "Непрочитанных сообщений: " + chat.unread;
            badge.setAttribute("aria-label", badge.title);
            bottom.append(badge);
        }
        content.append(top);
        if(chat.lastMessage || chat.marked || chat.unread > 0 || isTyping(chat.id)) content.append(bottom);

        item.append(portrait, content);

        item.addEventListener("click", () => {
            onSelect(chat);
        });

        chatList.append(item);
        if (focusedId === item.dataset.id) item.focus({ preventScroll: true });
    });

    observeInbox(chatList, viewerId);

    // Заголовок результатов поиска.
    if (messages.length > 0) {
        const heading = document.createElement("div");

        heading.className = "search-results-heading";

        const headingTitle = document.createElement("span");
        headingTitle.textContent = "Найденные сообщения";

        const count = document.createElement("span");
        count.className = "search-results-count";
        count.textContent = messages.length;

        heading.append(headingTitle, count);
        chatList.append(heading);
    }

    // Результаты поиска сообщений.
    messages.forEach(message => {
        const chat = allChats.find(
            item => String(item.id) === String(message.chatId)
        );

        if (!chat) return;

        const item = document.createElement("div");

        item.className = "search-message-item";
        item.tabIndex = 0;
        item.setAttribute("role","button");
        item.onkeydown = e => {
            if (e.key === "Enter" || e.key === " ") { e.preventDefault(); item.click(); }
        };
        item.dataset.messageId = message.id;
        item.dataset.chatId = message.chatId;

        // Информация о чате.
        const chatHeader = document.createElement("div");
        chatHeader.className = "search-result-chat-header";

        const chatIcon = document.createElement("div");
        chatIcon.className = "search-result-chat-icon";

        renderAvatar(chatIcon, chat);

        const chatInfo = document.createElement("div");
        chatInfo.className = "search-result-chat-info";

        const chatName = document.createElement("strong");
        chatName.className = "search-message-chat";
        chatName.textContent = chat.name || "Чат";

        const chatType = document.createElement("span");
        chatType.className = "search-result-chat-type";
        chatType.textContent = chat.saved ? "Избранное" : chat.channel ? "Канал" :
            chat.type === "group"
                ? "Групповой чат"
                : "Личный чат";

        const time = timeLabel("search-message-time", message.createdAt, message.time);

        chatInfo.append(chatName, chatType);
        chatHeader.append(chatIcon, chatInfo, time);

        // Найденное сообщение.
        const messageBlock = document.createElement("div");
        messageBlock.className = "search-result-message";

        const messageLabel = document.createElement("span");
        messageLabel.className = "search-result-label";
        messageLabel.textContent = "Найденное сообщение";

        const text = document.createElement("p");
        text.className = "search-message-text";

        text.append(
            highlightSearchText(message.text, searchQuery)
        );

        messageBlock.append(messageLabel, text);

        item.append(chatHeader, messageBlock);

        item.addEventListener("click", () => {
            onMessageSelect(message);
        });

        chatList.append(item);
    });
}
