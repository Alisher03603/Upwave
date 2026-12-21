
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

    searchInput.addEventListener("input", () => {
        clearTimeout(searchTimeout);

        const requestId = ++searchRequest;

        searchTimeout = setTimeout(async () => {
            const query = searchInput.value.trim();
            const currentChats = getChats();

            // Пустой поисковый запрос.
            if (!query) {
                onSelect(null, currentChats, []);
                return;
            }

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
    });
}
