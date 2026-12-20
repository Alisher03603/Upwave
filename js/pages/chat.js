
import { openUserProfile } from "./profile.js";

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

    // Обновляем аватар.
    headerAvatar.replaceChildren();

    if (chat.avatarUrl && chat.type !== "group") {
        const image = document.createElement("img");

        image.src = chat.avatarUrl;
        image.alt = "";
        image.className = "avatar-image";

        headerAvatar.append(image);
    } else {
        headerAvatar.textContent = chat.avatar || "?";
    }

    headerStatus.textContent = chat.status || "";

    // Вся шапка личного чата открывает профиль.
    const canOpenProfile =
        chat.type !== "group" && Boolean(chat.userId);

    chatHeader.classList.toggle(
        "profile-clickable",
        canOpenProfile
    );

    chatHeader.onclick = canOpenProfile
        ? (event) => {
            // Не открываем профиль при нажатии на кнопки.
            if (event.target.closest("button")) return;

            openUserProfile(chat.userId);
        }
        : null;

    renderMessages(chat);

    const messagesArea = document.getElementById("messagesArea");

    messagesArea.scrollTop = messagesArea.scrollHeight;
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

    // Автор чужого сообщения.
    if (message.author && !message.own) {
        const author = document.createElement("div");

        author.className = "message-author";
        author.textContent = message.author;

        // Определяем автора сообщения.
        const authorUser = chat.type === "group"
            ? chat.members?.find(
                member => member.id === message.senderId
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

    // Текст сообщения.
    const bubble = document.createElement("div");

    bubble.className = "message-bubble";
    bubble.textContent = message.text || "";

    // Время.
    const time = document.createElement("div");

    time.className = "message-time";
    time.textContent = message.time || "";

    messageElement.append(bubble, time);

    // Состояние отправки.
    if (message.pending) {
        const status = document.createElement("div");

        status.className = "message-status";
        status.textContent = "Отправляется...";

        messageElement.append(status);
    }

    // Ошибка отправки.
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

export function renderMessages(chat) {
    const messagesList = document.getElementById("messagesList");

    const fragment = document.createDocumentFragment();

    if (Array.isArray(chat.messages)) {
        chat.messages.forEach(message => {
            fragment.append(
                createMessageElement(message, chat)
            );
        });
    }

    messagesList.replaceChildren(fragment);
}
