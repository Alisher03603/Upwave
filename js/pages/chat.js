import { openUserProfile } from "./profile.js";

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

export function openChat(chat) {
    const welcome = document.getElementById("welcomeScreen");
    const messagesList = document.getElementById("messagesList");
    const messageFooter = document.getElementById("messageFooter");
    const chatHeader = document.getElementById("chatHeader");

    const headerName = document.getElementById("headerName");
    const headerAvatar = document.getElementById("headerAvatar");
    const headerStatus = document.getElementById("headerStatus");

    welcome.hidden = true;

    chatHeader.hidden = false;
    messagesList.hidden = false;
    messageFooter.hidden = false;

    headerName.textContent = chat.name || "Пользователь";

    headerAvatar.replaceChildren();

    if (chat.avatarUrl && chat.type !== "group") {
        const image = document.createElement("img");

        image.src = chat.avatarUrl;
        image.alt = "";
        image.className = "avatar-image";

        headerAvatar.append(image);
    } else {
        headerAvatar.textContent = chat.type === "group"
            ? (chat.avatar || "👥")
            : (chat.avatar || "?");
    }

    headerStatus.textContent = chat.status || "";

    const canOpenProfile =
        chat.type !== "group" && Boolean(chat.userId);

    chatHeader.classList.toggle(
        "profile-clickable",
        canOpenProfile
    );

    chatHeader.onclick = canOpenProfile
        ? (event) => {
            if (event.target.closest("button")) return;

            openUserProfile(chat.userId);
        }
        : null;
}

/* ==============================
   СОЗДАНИЕ СООБЩЕНИЯ
============================== */

function createMessageElement(message, chat) {
    const messageElement = document.createElement("div");

    messageElement.className = message.own
        ? "message own"
        : "message";

    messageElement.dataset.messageId = String(message.id);

    if (message.author && !message.own) {
        const author = document.createElement("div");

        author.className = "message-author";
        author.textContent = message.author;

        const authorUser = chat.type === "group"
            ? chat.members?.find(
                member => String(member.id) === String(message.senderId)
            )
            : null;

        const authorId = chat.type === "group"
            ? authorUser?.id
            : chat.userId;

        if (authorId) {
            author.classList.add("profile-clickable");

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

    messageElement.append(bubble, time);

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

export function renderMessages(chat, options = {}) {
    const messagesList = document.getElementById("messagesList");
    const messagesArea = document.getElementById("messagesArea");

    if (!messagesList || !messagesArea) return;

    const previousScrollTop = messagesArea.scrollTop;
    const wasAtBottom = isMessagesAtBottom();

    const fragment = document.createDocumentFragment();

    if (Array.isArray(chat.messages)) {
        chat.messages.forEach(message => {
            fragment.append(
                createMessageElement(message, chat)
            );
        });
    }

    messagesList.replaceChildren(fragment);

    /*
       forceBottom:
       true  — прокрутить вниз;
       false — не прокручивать вниз;
       undefined — сохранить прежнее поведение.
    */

    const shouldScrollToBottom =
        options.forceBottom === true
        || (
            options.forceBottom !== false
            && wasAtBottom
        );

    requestAnimationFrame(() => {
        if (shouldScrollToBottom) {
            messagesArea.scrollTop = messagesArea.scrollHeight;
        } else {
            messagesArea.scrollTop = previousScrollTop;
        }
    });
}