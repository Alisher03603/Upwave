
import { searchChatMessages } from "./services/chatService.js";

/* ==============================
   ГЛАВНЫЙ ПОИСК
============================== */

export function initNavigation(chats, onSelect) {
    const searchInput = document.getElementById("searchInput");

    if (!searchInput) return;

    let searchTimeout = null;
    let searchRequest = 0;

    // Получение актуального списка чатов.
    function getChats() {
        return typeof chats === "function"
            ? chats()
            : chats;
    }

    function clearSearch() {
        searchInput.value = "";
        searchInput.dispatchEvent(new Event("input"));
        searchInput.focus({ preventScroll: true });
    }
    const clear = document.getElementById("clearSearch");
    searchInput.parentElement.onclick = event => {
        if (!event.target.closest("button")) searchInput.focus({ preventScroll: true });
    };
    clear.onmousedown = event => event.preventDefault();
    clear.onclick = clearSearch;
    searchInput.onkeydown = event => {
        if (event.key !== "Escape" || event.isComposing) return;
        event.preventDefault();
        event.stopPropagation();
        if (searchInput.value) clearSearch();
        else searchInput.blur();
    };

    searchInput.oninput = () => {
        clearTimeout(searchTimeout);

        const requestId = ++searchRequest;
        if (!searchInput.value.trim()) {
            onSelect(null, getChats(), []);
            return;
        }

        searchTimeout = setTimeout(async () => {
            const query = searchInput.value.trim();
            const currentChats = getChats();

            const normalizedQuery = query.toLowerCase();

            // Поиск чатов и пользователей.
            const filteredChats = currentChats.filter(chat => {
                const name = (chat.name || "").toLowerCase();
                const username = (chat.username || "").toLowerCase();

                return (
                    name.includes(normalizedQuery) ||
                    username.includes(normalizedQuery)
                );
            });

            // Для короткого запроса ищем только чаты.
            if (query.length < 2) {
                onSelect(null, filteredChats, []);
                return;
            }

            try {
                // Поиск сообщений.
                const messages = await searchChatMessages(query);

                // Проверка актуальности запроса.
                if (requestId !== searchRequest) return;

                onSelect(
                    null,
                    filteredChats,
                    messages,
                    null
                );

            } catch (error) {
                console.error(
                    "Ошибка главного поиска:",
                    error
                );

                if (requestId !== searchRequest) return;

                onSelect(
                    null,
                    filteredChats,
                    [],
                    error.message
                );
            }

        }, 300);
    };
}
