
export function initNavigation(chats, onSelect) {
    const searchInput = document.getElementById("searchInput");

    if (!searchInput) return;

    let searchTimeout = null;

    searchInput.addEventListener("input", () => {
        clearTimeout(searchTimeout);

        searchTimeout = setTimeout(() => {
            const query = searchInput.value
                .toLowerCase()
                .trim();

            if (!query) {
                onSelect(null, chats);
                return;
            }

            const filteredChats = chats.filter(chat => {
                const name = (chat.name || "").toLowerCase();
                const username = (chat.username || "").toLowerCase();

                return (
                    name.includes(query) ||
                    username.includes(query)
                );
            });

            onSelect(null, filteredChats);

        }, 100);
    });
}
