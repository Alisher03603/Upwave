
import { openProfile } from "../pages/profile.js";

export function initMenu(currentUser) {
    const button = document.getElementById("menuButton");
    const popup = document.getElementById("menuPopup");
    const profileButton = document.getElementById("profileButton");
    const inviteManagerButton = document.getElementById("inviteManagerButton");

    // Меню доступно всем пользователям
    button.hidden = false;

    // Управление приглашениями доступно только владельцу
    const isOwner = currentUser?.role === "owner";

    inviteManagerButton.hidden = !isOwner;

    function closeMenu() {
        popup.hidden = true;
        button.setAttribute("aria-expanded", "false");
    }

    // Открытие и закрытие меню
    button.addEventListener("click", event => {
        event.stopPropagation();

        popup.hidden = !popup.hidden;

        button.setAttribute(
            "aria-expanded",
            String(!popup.hidden)
        );
    });

    // Клики внутри меню не закрывают его
    popup.addEventListener("click", event => {
        event.stopPropagation();
    });

    // Закрытие при клике вне меню
    document.addEventListener("click", closeMenu);

    // Закрытие клавишей Escape
    document.addEventListener("keydown", event => {
        if (event.key === "Escape") {
            closeMenu();
        }
    });

    // Профиль доступен всем
    profileButton.addEventListener("click", () => {
        closeMenu();
        openProfile();
    });
}
