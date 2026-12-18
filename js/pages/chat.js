
export function openChat(chat) {
    const welcome = document.getElementById("welcomeScreen");
    const messagesList = document.getElementById("messagesList");
    const messageFooter = document.getElementById("messageFooter");
    const chatHeader = document.getElementById("chatHeader");

    // Скрываем приветственный экран
    welcome.hidden = true;

    // Показываем элементы выбранного чата
    chatHeader.hidden = false;
    messagesList.hidden = false;
    messageFooter.hidden = false;

    // Обновляем информацию в шапке
    document.getElementById("headerName").textContent = chat.name;
    document.getElementById("headerAvatar").textContent = chat.avatar || "";
    document.getElementById("headerStatus").textContent = chat.status || "";

    // Отображаем сообщения
    renderMessages(chat);

    // Прокручиваем переписку вниз
    const messagesArea = document.getElementById("messagesArea");
    messagesArea.scrollTop = messagesArea.scrollHeight;
}


export function renderMessages(chat) {
    const messagesList = document.getElementById("messagesList");

    // Очищаем предыдущие сообщения
    messagesList.innerHTML = "";

    // Если сообщений нет
    if (!chat.messages || chat.messages.length === 0) {
        return;
    }

    chat.messages.forEach(message => {
        const messageElement = document.createElement("div");

        messageElement.className = message.own
            ? "message own"
            : "message";

        // Имя автора
        if (message.author && !message.own) {
            const author = document.createElement("div");
            author.className = "message-author";
            author.textContent = message.author;

            messageElement.append(author);
        }

        // Облачко сообщения
        const bubble = document.createElement("div");
        bubble.className = "message-bubble";
        bubble.textContent = message.text || "";

        // Время отправки
        const time = document.createElement("div");
        time.className = "message-time";
        time.textContent = message.time || "";

        messageElement.append(bubble, time);
        messagesList.append(messageElement);
    });
}
