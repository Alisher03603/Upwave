export function renderChatList(chats, onSelect) {
    const chatList = document.getElementById("chatList");

    chatList.innerHTML = "";

    chats.forEach(chat => {
        const item = document.createElement("div");

        item.className = "chat-item";
        item.dataset.id = chat.id;

        // Аватар
        const avatar = document.createElement("div");
        avatar.className = "avatar avatar-cyan";

        if (chat.avatarUrl && chat.type !== "group") {
            const image = document.createElement("img");

            image.src = chat.avatarUrl;
            image.alt = "";
            image.className = "avatar-image";

            avatar.append(image);
        } else {
            avatar.textContent = chat.avatar || "?";
        }

        // Основная информация
        const content = document.createElement("div");
        content.className = "chat-item-content";

        // Верхняя строка
        const top = document.createElement("div");
        top.className = "chat-item-top";

        const name = document.createElement("strong");
        name.className = "chat-item-name";
        name.textContent = chat.name || "Пользователь";

        const time = document.createElement("span");
        time.className = "chat-item-time";
        time.textContent = chat.time || "";

        // Нижняя строка
        const bottom = document.createElement("div");
        bottom.className = "chat-item-bottom";

        const message = document.createElement("p");
        message.className = "chat-item-message";
        message.textContent = chat.lastMessage || "";

        // Собираем элементы
        top.append(name, time);
        bottom.append(message);
        content.append(top, bottom);

        item.append(avatar, content);

        item.addEventListener("click", () => {
            onSelect(chat);
        });

        chatList.append(item);
    });
}