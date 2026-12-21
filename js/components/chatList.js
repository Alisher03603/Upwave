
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

    if (chat?.type === "group") {
        avatar.textContent = "Г";
        return;
    }

    if (chat?.avatarUrl) {
        const image = document.createElement("img");

        image.src = chat.avatarUrl;
        image.alt = "";
        image.className = "avatar-image";

        avatar.append(image);
        return;
    }

    avatar.textContent = getNicknameInitial(chat?.nickname);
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
    allChats = chats
) {
    const chatList = document.getElementById("chatList");

    if (!chatList) return;

    chatList.replaceChildren();

    const searchInput = document.getElementById("searchInput");
    const searchQuery = searchInput?.value || "";

    // Обычные чаты.
    chats.forEach(chat => {
        const item = document.createElement("div");

        item.className = "chat-item";
        item.dataset.id = chat.id;

        const avatar = document.createElement("div");
        avatar.className = "avatar avatar-cyan";

        renderAvatar(avatar, chat);

        const content = document.createElement("div");
        content.className = "chat-item-content";

        const top = document.createElement("div");
        top.className = "chat-item-top";

        const name = document.createElement("strong");
        name.className = "chat-item-name";
        name.textContent = chat.name || "Пользователь";

        const time = document.createElement("span");
        time.className = "chat-item-time";
        time.textContent = chat.time || "";

        const bottom = document.createElement("div");
        bottom.className = "chat-item-bottom";

        const message = document.createElement("p");
        message.className = "chat-item-message";
        message.textContent = chat.lastMessage || "";

        top.append(name, time);
        bottom.append(message);
        content.append(top, bottom);

        item.append(avatar, content);

        item.addEventListener("click", () => {
            onSelect(chat);
        });

        chatList.append(item);
    });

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
        chatType.textContent =
            chat.type === "group"
                ? "Групповой чат"
                : "Личный чат";

        const time = document.createElement("span");
        time.className = "search-message-time";
        time.textContent = message.time || "";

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
