
export function initNavigation(chats, onSelect) {
    const searchInput = document.getElementById("searchInput");

    searchInput.addEventListener("input", () => {
        const query = searchInput.value.toLowerCase().trim();

        const filteredChats = chats.filter(chat =>
            chat.name.toLowerCase().includes(query)
        );

        onSelect(null, filteredChats);
    });
}
