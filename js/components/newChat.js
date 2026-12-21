
import {
    searchUsers,
    getRecommendedUsers,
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

    if (
        !overlay ||
        !openButton ||
        !closeButton ||
        !searchInput ||
        !results
    ) {
        console.error("Элементы окна нового чата не найдены.");
        return;
    }

    let searchTimeout = null;
    let searchRequest = 0;
    let isCreating = false;

    let lastQuery = null;
    let lastResults = [];

    let recommendedUsers = null;

    /* ==============================
       ОТКРЫТИЕ И ЗАКРЫТИЕ
    ============================== */

    function openWindow() {
        overlay.hidden = false;

        searchInput.value = "";

        showMessage("");

        lastQuery = null;
        lastResults = [];
        recommendedUsers = null;

        performSearch("");

        searchInput.focus();
    }

    function closeWindow() {
        overlay.hidden = true;
        searchInput.value = "";

        clearTimeout(searchTimeout);

        searchRequest++;

        lastQuery = null;
        lastResults = [];
        recommendedUsers = null;
    }

    /* ==============================
       СООБЩЕНИЯ
    ============================== */

    function showMessage(text, type = "") {
        if (!message) return;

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

    /* ==============================
       ЗАГОЛОВОК СПИСКА
    ============================== */

    function renderHeading(text) {
        const heading = document.createElement("div");

        heading.className = "new-chat-results-heading";
        heading.textContent = text;

        results.append(heading);
    }

    /* ==============================
       ОТОБРАЖЕНИЕ ПОЛЬЗОВАТЕЛЕЙ
    ============================== */

    function renderUsers(users, isRecommended = false) {
        results.innerHTML = "";

        if (isRecommended) {
            renderHeading("Рекомендуемые пользователи");
        } else {
            renderHeading("Результаты поиска");
        }

        if (!users.length) {
            const placeholder = document.createElement("div");

            placeholder.className = "new-chat-placeholder";
            placeholder.textContent = isRecommended
                ? "Пока здесь нет других пользователей."
                : "Пользователи не найдены.";

            results.append(placeholder);

            lastResults = [];
            return;
        }

        const fragment = document.createDocumentFragment();

        users.forEach(user => {
            const button = document.createElement("button");

            button.type = "button";
            button.className = "user-result";
            button.dataset.userId = user.id;

            const avatar = document.createElement("div");
            avatar.className = "user-result-avatar";

            if (user.avatar_url) {
                const image = document.createElement("img");

                image.src = user.avatar_url;
                image.alt = "";
                image.loading = "lazy";

                image.onerror = () => {
                    image.remove();

                    avatar.textContent =
                        (user.display_name || user.username || "?")
                            .charAt(0)
                            .toUpperCase();
                };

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
            name.textContent =
                user.display_name || user.username;

            const username = document.createElement("span");
            username.className = "user-result-username";
            username.textContent = `@${user.username}`;

            info.append(name, username);

            const arrow = document.createElement("span");
            arrow.className = "user-result-arrow";
            arrow.textContent = "›";

            button.append(avatar, info, arrow);

            fragment.append(button);
        });

        results.append(fragment);

        lastResults = users;
    }

    /* ==============================
       ЗАГРУЗКА РЕКОМЕНДАЦИЙ
    ============================== */

    async function loadRecommendations(requestId) {
        if (recommendedUsers !== null) {
            if (requestId !== searchRequest || overlay.hidden) {
                return;
            }

            renderUsers(recommendedUsers, true);
            return;
        }

        showPlaceholder("Загружаем пользователей...");

        try {
            const users = await getRecommendedUsers(currentUser.id);

            if (
                requestId !== searchRequest ||
                overlay.hidden
            ) {
                return;
            }

            recommendedUsers = users;

            renderUsers(recommendedUsers, true);

        } catch (error) {
            if (
                requestId !== searchRequest ||
                overlay.hidden
            ) {
                return;
            }

            console.error(error);

            showPlaceholder(
                "Не удалось загрузить пользователей."
            );
        }
    }

    /* ==============================
       ВЫБОР ПОЛЬЗОВАТЕЛЯ
    ============================== */

    async function selectUser(user) {
        if (isCreating) return;

        isCreating = true;

        const buttons = results.querySelectorAll("button");

        buttons.forEach(button => {
            button.disabled = true;
        });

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

            buttons.forEach(button => {
                button.disabled = false;
            });

        } finally {
            isCreating = false;
        }
    }

    results.addEventListener("click", event => {
        const button = event.target.closest(".user-result");

        if (!button || !results.contains(button)) return;

        const user = lastResults.find(
            item => String(item.id) === button.dataset.userId
        );

        if (user) {
            selectUser(user);
        }
    });

    /* ==============================
       ПОИСК
    ============================== */

    async function performSearch(query) {
        const requestId = ++searchRequest;

        if (overlay.hidden) return;

        // Пустое поле или один символ:
        // показываем рекомендации.
        if (query.length < 2) {
            lastQuery = query;

            await loadRecommendations(requestId);
            return;
        }

        // Не повторяем уже выполненный поиск.
        if (query === lastQuery) {
            renderUsers(lastResults, false);
            return;
        }

        lastQuery = query;

        showPlaceholder("Ищем пользователей...");

        try {
            const users = await searchUsers(
                query,
                currentUser.id
            );

            if (
                requestId !== searchRequest ||
                overlay.hidden
            ) {
                return;
            }

            renderUsers(users, false);

        } catch (error) {
            if (
                requestId !== searchRequest ||
                overlay.hidden
            ) {
                return;
            }

            console.error(error);

            showPlaceholder(
                "Не удалось выполнить поиск."
            );
        }
    }

    /* ==============================
       СОБЫТИЯ
    ============================== */

    openButton.addEventListener("click", openWindow);
    document.getElementById("welcomeNewChat").addEventListener("click", openWindow);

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
            .replace(/^@+/, "")
            .trim()
            .toLowerCase();

        // Сразу отменяем предыдущий запрос.
        searchRequest++;

        searchTimeout = setTimeout(() => {
            performSearch(query);
        }, 180);
    });
}
