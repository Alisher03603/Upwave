
import {
    searchUsers,
    createDirectChat
} from "../services/chatService.js";

/* ==============================
   НОВЫЙ ЧАТ
============================== */

export function initNewChat(currentUser, onChatCreated) {
    const overlay = document.getElementById("newChatOverlay");
    const openButton = document.getElementById("newChatButton");
    const closeButton = document.getElementById("closeNewChatButton");

    const searchInput = document.getElementById("userSearchInput");
    const results = document.getElementById("userSearchResults");
    const message = document.getElementById("newChatMessage");

    if (!overlay || !openButton || !closeButton || !searchInput || !results) {
        console.error("Элементы окна нового чата не найдены.");
        return;
    }

    let searchTimeout = null;
    let searchRequest = 0;
    let isCreating = false;

    function openWindow() {
        overlay.hidden = false;
        searchInput.value = "";
        message.textContent = "";
        message.className = "new-chat-message";

        results.innerHTML = `
            <div class="new-chat-placeholder">
                Введи username, чтобы найти пользователя.
            </div>
        `;

        searchInput.focus();
    }

    function closeWindow() {
        overlay.hidden = true;
        searchInput.value = "";
        clearTimeout(searchTimeout);
        searchRequest++;
    }

    function showMessage(text, type = "") {
        message.textContent = text;
        message.className = `new-chat-message ${type}`;
    }

    function showPlaceholder(text) {
        results.innerHTML = "";

        const placeholder = document.createElement("div");
        placeholder.className = "new-chat-placeholder";
        placeholder.textContent = text;

        results.append(placeholder);
    }

    function renderUsers(users) {
        results.innerHTML = "";

        if (users.length === 0) {
            showPlaceholder("Пользователи не найдены.");
            return;
        }

        users.forEach(user => {
            const button = document.createElement("button");
            button.type = "button";
            button.className = "user-result";

            const avatar = document.createElement("div");
            avatar.className = "user-result-avatar";

            if (user.avatar_url) {
                const image = document.createElement("img");
                image.src = user.avatar_url;
                image.alt = "";
                avatar.append(image);
            } else {
                avatar.textContent =
                    (user.display_name || user.username || "?")
                    .charAt(0)
                    .toUpperCase();
            }

            const info = document.createElement("div");
            info.className = "user-result-info";

            const name = document.createElement("span");
            name.className = "user-result-name";
            name.textContent = user.display_name || user.username;

            const username = document.createElement("span");
            username.className = "user-result-username";
            username.textContent = `@${user.username}`;

            info.append(name, username);

            const arrow = document.createElement("span");
            arrow.className = "user-result-arrow";
            arrow.textContent = "›";

            button.append(avatar, info, arrow);

            button.addEventListener("click", () => {
                selectUser(user, button);
            });

            results.append(button);
        });
    }

    async function selectUser(user, button) {
        if (isCreating) return;

        isCreating = true;

        const buttons = results.querySelectorAll("button");
        buttons.forEach(item => item.disabled = true);

        showMessage("Открываем чат...");

        try {
            const chatId = await createDirectChat(user.id);

            closeWindow();

            await onChatCreated({
                id: chatId,
                user
            });

        } catch (error) {
            console.error(error);

            showMessage(
                error.message || "Не удалось открыть чат.",
                "error"
            );

            buttons.forEach(item => item.disabled = false);
            button.disabled = false;

        } finally {
            isCreating = false;
        }
    }

    async function performSearch(query) {
        const requestId = ++searchRequest;

        if (query.length < 2) {
            showPlaceholder("Введи минимум 2 символа.");
            return;
        }

        showPlaceholder("Ищем пользователей...");

        try {
            const users = await searchUsers(query, currentUser.id);

            if (requestId !== searchRequest) return;

            renderUsers(users);

        } catch (error) {
            if (requestId !== searchRequest) return;

            console.error(error);
            showPlaceholder("Не удалось выполнить поиск.");
        }
    }

    openButton.addEventListener("click", openWindow);
    closeButton.addEventListener("click", closeWindow);

    overlay.addEventListener("click", event => {
        if (event.target === overlay) {
            closeWindow();
        }
    });

    document.addEventListener("keydown", event => {
        if (event.key === "Escape" && !overlay.hidden) {
            closeWindow();
        }
    });

    searchInput.addEventListener("input", () => {
        clearTimeout(searchTimeout);

        const query = searchInput.value
            .trim()
            .replace(/^@/, "")
            .toLowerCase();

        searchTimeout = setTimeout(() => {
            performSearch(query);
        }, 300);
    });
}
