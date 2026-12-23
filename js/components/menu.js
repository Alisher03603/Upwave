
import { initNotificationsButton } from "../services/notifications.js";
import { openProfile } from "../pages/profile.js";

export function initMenu(currentUser) {
    const button = document.getElementById("menuButton");
    const popup = document.getElementById("menuPopup");
    const profileButton = document.getElementById("profileButton");

    // Меню доступно всем пользователям
    button.hidden = false;
    const notificationsButton = document.getElementById("notificationsButton");
    initNotificationsButton(notificationsButton);
    notificationsButton?.addEventListener("click", closeMenu);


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
